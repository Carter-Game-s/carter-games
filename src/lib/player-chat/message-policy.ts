import { db } from "./server";
export function communityMessage(input: unknown) {
  if (typeof input !== "string") throw new Error("Enter a message.");
  const text = input
    .replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
  if (!text || text.length > 500) throw new Error("Enter 1 to 500 characters.");
  if (
    /\b(?:fuck(?:er|ing)?|shit(?:ty)?|bitch(?:es)?|cunt|nigg(?:er|a)s?)\b/i.test(
      text,
    )
  )
    throw new Error("Please use appropriate language.");
  if (
    /(?:javascript:|data:|\b(?:discord\.gg|bit\.ly|tinyurl\.com)\/|https?:\/\/[^\s]*(?:xn--|\.(?:exe|msi|apk|scr|zip)(?:[/?#\s]|$)))/i.test(
      text,
    )
  )
    throw new Error("That link is blocked.");
  return text;
}
export function enforceMessageBudget(user: string, now: number) {
  const recent =
    Number(
      db()
        .prepare(
          `SELECT count(*) AS n FROM
    (SELECT created FROM messages WHERE user=? ORDER BY id DESC LIMIT 5) WHERE created>?`,
        )
        .get(user, now - 8000)?.n,
    ) +
    Number(
      db()
        .prepare(
          `SELECT count(*) AS n FROM
    (SELECT created FROM player_chat_room_messages WHERE user=? ORDER BY id DESC LIMIT 5) WHERE created>?`,
        )
        .get(user, now - 8000)?.n,
    );
  if (recent >= 5) throw new Error("You are sending messages too quickly.");
}
