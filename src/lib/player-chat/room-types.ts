export const roomPermissions = [
  "send",
  "links",
  "mentions",
  "invite",
  "manage-invites",
  "pin",
  "delete-messages",
  "mute",
  "kick",
  "ban",
  "settings",
  "moderators",
  "pause",
  "slow",
  "history",
  "reports",
] as const;
export type RoomPermission = (typeof roomPermissions)[number];
export type RoomVisibility = "public" | "private" | "invite";
export type PublicRoom = {
  id: string;
  name: string;
  count: number;
  owner: string;
  visibility: RoomVisibility;
  description: string;
  category: string;
  icon: string;
  rules: string;
  memberLimit: number;
  archived: number;
  memberRole: string | null;
  favorite: number;
  notify: number;
  unread: number;
};
export type RoomMember = {
  id: string;
  name: string;
  role: string;
  online?: boolean;
};
export type RoomInfo = {
  asOf: number;
  privateRoomsEnabled: boolean;
  room: PublicRoom;
  permissions: RoomPermission[];
  members: RoomMember[];
  pinned: RoomMessage | null;
  reports: {
    id: number;
    message: number;
    target: string;
    targetName: string | null;
    text: string;
    reason: string;
    created: number;
    status: string;
    resolution: string | null;
  }[];
  restrictions: {
    id: string;
    kind: string;
    reason: string;
    created: number;
    expires: number | null;
    target: string | null;
    targetName: string | null;
    revocable: boolean;
  }[];
  audit: {
    id: number;
    actor: string;
    action: string;
    reason: string;
    created: number;
  }[];
  invites: {
    id: string;
    creator: string;
    created: number;
    expires: number;
    max_uses: number;
    uses: number;
    revoked: number | null;
  }[];
};
export type RoomMessage = {
  id: number;
  user: string;
  name: string;
  text: string;
  created: number;
};
