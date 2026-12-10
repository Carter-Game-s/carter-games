export type CommunityScope = "platform" | "main" | "rooms";
export type CommunityKind =
  "pause" | "mute" | "ban" | "create" | "invite" | "guest" | "slow";
export type CommunityRestriction = {
  id: string;
  kind: CommunityKind;
  scope: CommunityScope;
  rooms: string[];
  target: string | null;
  reason: string;
  actor: string;
  created: number;
  expires: number | null;
  revoked: number | null;
  seconds: number;
};
export type CommunityState = {
  restrictions: CommunityRestriction[];
  asOf: number;
};
export function applicableRestrictions(
  state: CommunityState,
  room: string,
  now = Date.now(),
) {
  return state.restrictions.filter(
    (r) =>
      !r.revoked &&
      (r.expires === null || r.expires > now) &&
      (r.scope === "platform" ||
        (r.scope === "main" ? !room : r.rooms.includes(room))),
  );
}
