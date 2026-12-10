"use client";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ComponentType,
} from "react";
import { MessageCircle } from "lucide-react";
import styles from "./player.module.css";

// A visitor who only plays games does not need a chat session, message history or stream.
// Once opened, the widget stays mounted in the shared shell across page navigation.
export function ChatLauncher() {
  const [Chat, setChat] = useState<ComponentType<{
    initialOpen?: boolean;
  }> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const invitationAttempted = useRef(false);
  const activate = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const loadedChat = await import("./chat");
      setChat(() => loadedChat.GlobalChat);
    } catch {
      setError("Chat could not load. Select the chat button to retry.");
    } finally {
      setLoading(false);
    }
  }, [loading]);
  useEffect(() => {
    if (
      !invitationAttempted.current &&
      new URLSearchParams(window.location.hash.slice(1)).has("roomInvite")
    ) {
      invitationAttempted.current = true;
      void activate();
    }
  }, [activate]);
  if (Chat) return <Chat initialOpen />;
  return (
    <>
      <button
        className={styles.launch}
        aria-label="Global Chat"
        aria-expanded={false}
        aria-busy={loading}
        disabled={loading}
        onClick={() => void activate()}
      >
        <MessageCircle aria-hidden="true" size={23} />
      </button>
      {error && (
        <p className={styles.launchError} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
