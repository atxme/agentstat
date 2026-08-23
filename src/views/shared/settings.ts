import * as vscode from "vscode";
import type { ModelRates } from "../../domain/pricing";
import type { PricingSettings } from "../dashboard/view-model";

const RATE_KEYS: (keyof ModelRates)[] = ["input", "output", "cacheWrite", "cacheRead"];

function readRates(value: unknown): Partial<ModelRates> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const source = value as Record<string, unknown>;
  const rates: Partial<ModelRates> = {};
  for (const key of RATE_KEYS) {
    const rate = source[key];
    // A negative or non-numeric override is discarded rather than applied.
    if (typeof rate === "number" && Number.isFinite(rate) && rate >= 0) rates[key] = rate;
  }
  return Object.keys(rates).length > 0 ? rates : undefined;
}

/**
 * Reads cost settings, ignoring anything malformed.
 *
 * Overrides are user-supplied, so every entry is validated: a bad value must
 * leave the catalogue rate in place, never produce a wrong price.
 */
export function readPricingSettings(): PricingSettings {
  const configuration = vscode.workspace.getConfiguration("agentstat");
  const enabled = configuration.get<boolean>("pricing.estimateCost") ?? true;
  const raw = configuration.get<Record<string, unknown>>("pricing.overrides") ?? {};
  const overrides: Record<string, Partial<ModelRates>> = {};
  for (const [model, value] of Object.entries(raw)) {
    const rates = readRates(value);
    if (rates) overrides[model.trim().toLowerCase()] = rates;
  }
  return { enabled, overrides };
}
