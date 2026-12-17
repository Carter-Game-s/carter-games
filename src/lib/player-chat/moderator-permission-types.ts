export const moderatorCapabilities = [
  ["dashboard", "Access the main-chat moderation workspace"],
  ["messages.hide", "Hide individual main-chat messages"],
  ["messages.clear-public", "Clear main-chat or public-room message views"],
  ["reports.manage", "Resolve, dismiss or reopen main-chat reports"],
  ["reports.priority", "Change main-chat report priority"],
  ["users.warn", "Issue and review existing platform warnings"],
  ["users.note", "Append moderator notes"],
  ["users.mute", "Issue existing platform-wide mutes"],
  ["users.unmute", "Revoke existing legacy mutes"],
  ["users.label", "Manage saved player labels"],
  ["audit.view", "View the main moderation activity feed"],
] as const;
export type ModeratorCapability = (typeof moderatorCapabilities)[number][0];
const actions: Record<string, ModeratorCapability> = {
  hide: "messages.hide",
  "purge-preview": "messages.clear-public",
  "purge-apply": "messages.clear-public",
  "clear-room": "messages.clear-public",
  resolve: "reports.manage",
  dismiss: "reports.manage",
  reopen: "reports.manage",
  priority: "reports.priority",
  warn: "users.warn",
  "warning-history": "users.warn",
  note: "users.note",
  mute: "users.mute",
  unmute: "users.unmute",
  "set-label": "users.label",
  "clear-label": "users.label",
};
export function permissionForModeratorAction(action: string) {
  return Object.hasOwn(actions, action) ? actions[action] : undefined;
}
