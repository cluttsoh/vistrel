import type { PlayerPlatform } from "./adapter";
import { VnnoxPlayerPlatform, type VnnoxConfig } from "./http";
import { MockPlayerPlatform } from "./mock";
import { RoutedPlayerPlatform } from "./routed";

export type { PlayerPlatform } from "./adapter";
export { MAX_PLAYERS_PER_CALL } from "./adapter";
export * from "./types";
export { MockPlayerPlatform } from "./mock";
export { VnnoxPlayerPlatform } from "./http";
export { RoutedPlayerPlatform, isSimulatedPlayer, simulatedPlayerId } from "./routed";

/**
 * Picks the player platform from the environment.
 *   VNNOX_MODE=mock (default)  in-memory, no network
 *   VNNOX_MODE=live            NovaCloud Open Platform; needs VNNOX_APP_KEY and VNNOX_APP_SECRET.
 *                              Panels staff mark as demo screens (panel_vnnox.simulated)
 *                              still go to the mock, as player "mock-<panel id>".
 * Only server code (and the publish worker) may call this: it reads secrets.
 */
export function createPlayerPlatform(
  env: Record<string, string | undefined> = process.env,
  hooks: Pick<VnnoxConfig, "onCall"> = {},
): PlayerPlatform {
  const mode = env.VNNOX_MODE ?? "mock";
  if (mode === "mock") return new MockPlayerPlatform();
  if (mode !== "live") throw new Error(`Unknown VNNOX_MODE "${mode}" (use mock or live).`);

  const appKey = env.VNNOX_APP_KEY;
  const appSecret = env.VNNOX_APP_SECRET;
  if (!appKey || !appSecret) {
    throw new Error("VNNOX_MODE=live needs VNNOX_APP_KEY and VNNOX_APP_SECRET.");
  }
  return new RoutedPlayerPlatform(
    new VnnoxPlayerPlatform({
      appKey,
      appSecret,
      baseUrl: env.VNNOX_BASE_URL,
      onCall: hooks.onCall,
    }),
  );
}
