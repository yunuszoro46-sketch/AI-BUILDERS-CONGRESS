export const SIMULATED_PREFIX: string;
export type SeedReport = {
  id: string; kind: "sos" | "hazard"; device_id: string; created_at: string; lat: number; lon: number; accuracy_m: number;
  location_source: string; people?: string; situation?: string; hazard_type?: string; edge_id?: string; note: string;
  name?: string; blood_group?: string; age?: number; lang: string; app_version: string;
};
export type Seed = { seed: number; reports: SeedReport[] };
export function buildSeed(o: { graph: unknown; area: { id: string; bbox: { west: number; south: number; east: number; north: number } }; seed?: number; now?: Date }): Seed;
export function buildSurge(o: { graph: unknown; area: { id: string; bbox: { west: number; south: number; east: number; north: number } }; seed?: number; now?: Date }): Seed;
export function runSeed(o: { fetch?: (url: string, init?: RequestInit) => Promise<Response>; gateway: string; seed: Seed; assess?: boolean }): Promise<{
  posted: number; failed: number; receipts: Record<string, string>; errors: string[];
}>;
