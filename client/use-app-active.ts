import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** False while the app is in the background, so tiles stop subscribing and polling. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setActive(state !== "background"));
    return () => subscription.remove();
  }, []);
  return active;
}
