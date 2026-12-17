import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RoomTools } from "@/components/player/room-tools";
import type { PublicRoom, RoomInfo } from "@/lib/player-chat/room-types";

afterEach(() => vi.unstubAllGlobals());

const room = {
  id: "room-id",
  name: "Games",
  count: 4,
  owner: "owner-id",
  visibility: "public",
  description: "",
  category: "games",
  icon: "games",
  rules: "",
  memberLimit: 20,
  archived: 0,
  memberRole: "moderator",
  favorite: 0,
  notify: 1,
  unread: 0,
} as PublicRoom;
const info = {
  asOf: 1_700_000_000_000,
  privateRoomsEnabled: true,
  room,
  permissions: ["mute", "kick"],
  members: [
    { id: "owner-id", name: "Owner", role: "owner" },
    { id: "moderator-id", name: "Mod", role: "moderator" },
    { id: "player-a", name: "Player A", role: "member" },
    { id: "player-b", name: "Player B", role: "member" },
  ],
  pinned: null,
  reports: [],
  restrictions: [],
  audit: [],
  invites: [],
} as RoomInfo;

it("applies bounded room moderation sequentially and reports partial failures", async () => {
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  const request = vi.fn(
    async (_op: string, fields?: Record<string, unknown>) => {
      calls.push(fields ?? {});
      if ((fields?.settings as { target?: string })?.target === "player-b")
        throw new Error("Target permissions changed.");
      return { info };
    },
  );
  render(
    <RoomTools
      room={room}
      userId="moderator-id"
      version={0}
      request={request}
      changed={vi.fn()}
      left={vi.fn()}
      inspection={info}
    />,
  );
  fireEvent.click(screen.getByText("Room information & controls"));
  fireEvent.change(screen.getByLabelText("Room action reason"), {
    target: { value: "Coordinated room flooding" },
  });
  const playerA = screen.getByLabelText("Player A");
  const playerB = screen.getByLabelText("Player B");
  fireEvent.change(screen.getByLabelText("Bulk restriction duration"), {
    target: { value: "60" },
  });
  fireEvent.click(playerA);
  fireEvent.click(playerB);
  expect(screen.queryByLabelText("Owner")).toBeNull();
  expect(screen.queryByLabelText("Mod")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Apply to 2" }));

  await waitFor(() => expect(calls).toHaveLength(2));
  expect(
    calls.map((call) => (call.settings as { target: string }).target),
  ).toEqual(["player-a", "player-b"]);
  expect(
    calls.map((call) => (call.settings as { minutes: number }).minutes),
  ).toEqual([60, 60]);
  expect(await screen.findByRole("status")).toHaveTextContent(
    "1 actions applied; 1 failed",
  );
  expect(window.confirm).toHaveBeenCalledOnce();
});

it("applies configured room pause and slow mode durations", async () => {
  const controlInfo = { ...info, permissions: ["pause", "slow"] } as RoomInfo;
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  const request = vi.fn(
    async (_op: string, fields?: Record<string, unknown>) => {
      calls.push(fields ?? {});
      return { info: controlInfo };
    },
  );
  render(
    <RoomTools
      room={room}
      userId="moderator-id"
      version={0}
      request={request}
      changed={vi.fn()}
      left={vi.fn()}
      inspection={controlInfo}
    />,
  );
  fireEvent.click(screen.getByText("Room information & controls"));
  fireEvent.change(screen.getByLabelText("Room action reason"), {
    target: { value: "Coordinated room flooding" },
  });
  fireEvent.change(screen.getByLabelText("Room control duration"), {
    target: { value: "60" },
  });
  fireEvent.change(screen.getByLabelText("Room slow mode interval"), {
    target: { value: "30" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Pause room for 1 hour" }),
  );
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0].action).toBe("pause");
  expect(calls[0].settings).toMatchObject({ minutes: 60 });
  fireEvent.click(
    screen.getByRole("button", {
      name: "Enable 30-second slow mode for 1 hour",
    }),
  );
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1].action).toBe("slow");
  expect(calls[1].settings).toMatchObject({ minutes: 60, seconds: 30 });
});

it("offers confirmed member-list moderation actions only for eligible targets", async () => {
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  const request = vi.fn(
    async (_op: string, fields?: Record<string, unknown>) => {
      calls.push(fields ?? {});
      return { info };
    },
  );
  render(
    <RoomTools
      room={room}
      userId="moderator-id"
      version={0}
      request={request}
      changed={vi.fn()}
      left={vi.fn()}
      inspection={info}
    />,
  );
  fireEvent.click(screen.getByText("Room information & controls"));
  fireEvent.change(screen.getByLabelText("Room action reason"), {
    target: { value: "Coordinated room flooding" },
  });
  expect(screen.queryByRole("button", { name: "Kick Owner" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Kick Mod" })).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Mute Player A for 15 minutes" }),
  );
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]).toMatchObject({
    action: "mute",
    settings: { target: "player-a", minutes: 15 },
  });
  expect(window.confirm).toHaveBeenCalledOnce();
});

it("shows the required reason field for invite-only permission grants", async () => {
  const invitationInfo = {
    ...info,
    permissions: ["manage-invites"],
    invites: [
      {
        id: "invite-id",
        creator: "moderator-id",
        created: Date.now(),
        expires: Date.now() + 60_000,
        max_uses: 10,
        uses: 0,
        revoked: null,
      },
    ],
  } as RoomInfo;
  const request = vi.fn(async () => ({ info: invitationInfo }));
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  render(
    <RoomTools
      room={room}
      userId="moderator-id"
      version={0}
      request={request}
      changed={vi.fn()}
      left={vi.fn()}
      inspection={invitationInfo}
    />,
  );
  fireEvent.click(screen.getByText("Room information & controls"));
  fireEvent.change(screen.getByLabelText("Room action reason"), {
    target: { value: "Revoking a compromised invitation" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revoke invitation" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      "room-manage",
      expect.objectContaining({ action: "revoke-invite" }),
    ),
  );
  expect(window.confirm).toHaveBeenCalledOnce();
});

it("creates an invitation with the selected bounded expiry and use limit", async () => {
  const inviteInfo = { ...info, permissions: ["invite"] } as RoomInfo;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ info: inviteInfo }) })),
  );
  const request = vi.fn(async () => ({
    invite: { token: "a".repeat(64) },
    info: inviteInfo,
  }));
  render(
    <RoomTools
      room={room}
      userId="owner-id"
      version={0}
      request={request}
      changed={vi.fn()}
      left={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText("Room information & controls"));
  await screen.findByRole("button", { name: "Create invitation" });
  fireEvent.change(screen.getByLabelText("Invitation expiry"), {
    target: { value: "10080" },
  });
  fireEvent.change(screen.getByLabelText("Invitation maximum uses"), {
    target: { value: "5" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("room-invite", {
      room: "room-id",
      settings: { minutes: 10080, uses: 5 },
    }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Invitation valid for 7 days and 5 new members.",
  );
  expect(
    (screen.getByLabelText(/Invitation link/) as HTMLInputElement).value,
  ).toContain("roomInvite=");
});

it("marks exhausted room invitations as used up and removes the revoke action", () => {
  const inviteInfo = {
    ...info,
    permissions: ["manage-invites"],
    invites: [
      {
        id: "exhausted-invite",
        creator: "owner-id",
        created: Date.now() - 60_000,
        expires: Date.now() + 60_000,
        max_uses: 5,
        uses: 5,
        revoked: null,
      },
    ],
  } as RoomInfo;
  render(
    <RoomTools
      room={room}
      userId="moderator-id"
      version={0}
      request={vi.fn(async () => ({ info: inviteInfo }))}
      changed={vi.fn()}
      left={vi.fn()}
      inspection={inviteInfo}
    />,
  );
  fireEvent.click(screen.getByText("Room information & controls"));
  expect(screen.getByText(/Used up/)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Revoke invitation" }),
  ).toBeNull();
});
