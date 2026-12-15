#!/usr/bin/env python3
"""Manage only the two Carter Games hosts through existing local NPM.
Credentials/config snapshots stay root-private outside Git. Run one step at a time.
"""
import argparse
import datetime
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import socket
import sqlite3
import subprocess
import urllib.error
import urllib.request

OLD = 'play.pageflare.net'
NEW = 'play.thecarter.xyz'
IP = '45.131.65.252'
ROOT = Path('/opt/carter-games-npm')
BASE = Path('/opt/carter-games-production')

def canonical_ready(html):
    class CanonicalParser(HTMLParser):
        def __init__(self):
            super().__init__()
            self.urls = []

        def handle_starttag(self, tag, attrs):
            values = dict(attrs)
            if tag == 'link' and values.get('rel') == 'canonical':
                self.urls.append(values.get('href'))

    parser = CanonicalParser()
    parser.feed(html)
    # Next.js normalizes the root URL by omitting the trailing slash.
    return len(parser.urls) == 1 and parser.urls[0] in ('https://' + NEW, 'https://' + NEW + '/')

def call(path, body=None, method=None, token=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    request = urllib.request.Request('http://127.0.0.1:8181/api' + path,
        data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        # Do not echo request bodies, tokens, credentials or provider error dumps.
        raise SystemExit('NPM request failed: ' + path + ' HTTP ' + str(error.code))

def dns_ready():
    for resolver in ['1.1.1.1', '8.8.8.8']:
        addresses = subprocess.check_output(['dig', '@' + resolver, '+short', NEW, 'A'], text=True).split()
        ipv6 = subprocess.check_output(['dig', '@' + resolver, '+short', NEW, 'AAAA'], text=True).split()
        if addresses != [IP] or ipv6:
            raise SystemExit('DNS must resolve only to Carter Games IPv4 before certificate/cutover.')
    if IP not in {row[4][0] for row in socket.getaddrinfo(NEW, 443, type=socket.SOCK_STREAM)}:
        raise SystemExit('Local DNS has not reached the new VPS yet.')

def backup(old, new):
    folder = BASE / 'backups' / ('domain-proxy-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    folder.mkdir(mode=0o700)
    source = sqlite3.connect(ROOT / 'data/database.sqlite')
    target = sqlite3.connect(folder / 'npm.sqlite')
    source.backup(target)
    assert target.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    target.close(); source.close()
    snapshot = folder / 'hosts.json'
    snapshot.write_text(json.dumps({'old': old, 'new': new}))
    snapshot.chmod(0o600); (folder / 'npm.sqlite').chmod(0o600)
    print('Verified private proxy backup:', folder)

COMMON = '''
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Carter-Browser-User "";
  proxy_set_header Authorization "";
  proxy_pass http://10.0.27.1:3100;
'''

def redirect_config():
    # Only the explicit recovery document and its assets/account API stay on
    # the old origin, so users can export local data and register old guests.
    return '''
location = /migration-recovery {
  if ($scheme != https) { return 301 https://play.pageflare.net$request_uri; }
''' + COMMON + '''
}
location ^~ /_next/ {
''' + COMMON + '''
}
location = /api/player-chat {
  if ($scheme != https) { return 403; }
  proxy_buffering off;
  proxy_read_timeout 120s;
''' + COMMON + '''
}
location / { return 301 https://play.thecarter.xyz$request_uri; }
'''

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('step', choices=['certificate', 'enable-new', 'redirect-old'])
    parser.add_argument('--expected-revision')
    args = parser.parse_args()
    dns_ready()
    token = call('/tokens', json.loads((ROOT / 'admin.json').read_text()))['token']
    hosts = call('/nginx/proxy-hosts', token=token)
    old = next(h for h in hosts if h['domain_names'] == [OLD])
    new = next(h for h in hosts if h['domain_names'] == [NEW])
    if any((h['forward_host'], h['forward_port']) != ('10.0.27.1', 3100) for h in [old, new]):
        raise SystemExit('Refusing to overwrite an unexpected upstream.')
    backup(old, new)
    forward_file = BASE / 'domain-forward-config.conf'
    if not forward_file.exists() and 'return 301 https://' + NEW not in old['advanced_config']:
        forward_file.write_text(old['advanced_config']); forward_file.chmod(0o600)
    if args.step == 'certificate':
        certs = call('/nginx/certificates', token=token)
        cert = next((c for c in certs if c['provider'] == 'letsencrypt' and c['domain_names'] == [NEW]), None)
        if not cert:
            cert = call('/nginx/certificates', {'provider': 'letsencrypt', 'domain_names': [NEW], 'meta': {'dns_challenge': False}}, token=token)
        result = call('/nginx/proxy-hosts/' + str(new['id']), {'certificate_id': cert['id'], 'ssl_forced': True, 'http2_support': True}, 'PUT', token)
    elif args.step == 'enable-new':
        if not new['certificate_id']:
            raise SystemExit('Issue and attach the new certificate first.')
        # Validate public TLS without ignoring certificate failures. Pending503 is expected.
        try:
            urllib.request.urlopen('https://' + NEW + '/', timeout=15).close()
        except urllib.error.HTTPError as error:
            if error.code != 503:
                raise
        result = call('/nginx/proxy-hosts/' + str(new['id']), {'advanced_config': forward_file.read_text(), 'allow_websocket_upgrade': True}, 'PUT', token)
    else:
        revision = args.expected_revision or ''
        if not re.fullmatch('[a-f0-9]{40}', revision) or (BASE / 'current/.release-revision').read_text().strip() != revision:
            raise SystemExit('Supply the exact verified active release SHA.')
        with urllib.request.urlopen('https://' + NEW + '/', timeout=15) as response:
            html = response.read().decode()
        if not canonical_ready(html):
            raise SystemExit('New canonical deployment is not publicly active.')
        with urllib.request.urlopen('https://' + NEW + '/api/player-chat?capability-health=1', timeout=15) as response:
            if json.load(response).get('protocol') != 'moderator-capabilities-v1':
                raise SystemExit('Community health check failed.')
        result = call('/nginx/proxy-hosts/' + str(old['id']), {'advanced_config': redirect_config(), 'ssl_forced': False}, 'PUT', token)
    if not result.get('meta', {}).get('nginx_online'):
        raise SystemExit('NPM did not activate this host; use the private snapshot to restore it.')
    subprocess.run(['docker', 'exec', 'carter-games-npm', 'nginx', '-t'], check=True)
    print('Completed Carter Games domain step:', args.step)

if __name__ == '__main__':
    main()
