// Run as the application service user with PLAYER_CHAT_DB supplied privately.
// This must succeed before a release is activated. Schema changes are transactional.
import { db } from "../../src/lib/player-chat/server";
if (!process.env.PLAYER_CHAT_DB)
  throw new Error("Community database is not configured.");
const database = db();
const check = database.prepare("PRAGMA quick_check").get();
if (check?.quick_check !== "ok")
  throw new Error("Community database integrity check failed.");
database.close();
console.log("Community migration and integrity check passed.");
