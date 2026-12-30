// Protocol v1 snapshot exported by ccf-server. Keep this file inside the client project.

export const PROTOCOL_VERSION = 1 as const
export const UPDATE_INTERVAL_MS = 50 as const

export type Animation = "idle" | "running" | "runningBackwards" | "jumping";

export type PlayerState = { x: number, y: number, z: number, rotationX: number, rotationY: number, rotationZ: number, animation: Animation, };

export type ClientMessage = { "type": "updatePlayer", player: PlayerState, };

export type ServerMessage = { "type": "welcome", version: number, sessionId: string, players: { [key in string]?: PlayerState }, } | { "type": "state", players: { [key in string]?: PlayerState }, } | { "type": "error", message: string, };

export type HealthResponse = { ok: boolean, service: string, version: number, };
