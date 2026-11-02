export const SIMULATED_PREFIX: string;
export type SeedReport = {
  id: string; kind: "sos" | "hazard"; device_id: string; created_at: string; lat: number; lon: number; accuracy_m: number;
  location_source: string; people?: string; situation?: string; hazard_type?: string; edge_id?: string; note: string;
  name?: string; blood_group?: string; age?: number; lang: string; app_version: string;
};
export type Seed = { seed: number; reports: SeedReport[]; verifier: { id: string; action: "acknowledged" | "confirmed" | "cleared" | "locate"; reason?: string }[] };
export function buildSeed(o: { graph: unknown; ward: { bbox: { west: number; south: number; east: number; north: number } }; seed?: number; now?: Date }): Seed;
export function runSeed(o: { fetch?: (url: string, init?: RequestInit) => Promise<Response>; gateway: string; seed: Seed; pin?: string }): Promise<{
  posted: number; failed: number; receipts: Record<string, string>; verifier_done: number; verifier_failed: number; verifier_skipped: boolean; errors: string[];
}>;
