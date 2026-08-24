import type { ProviderId } from "../domain/usage";
import { ClaudeProvider } from "./claude/provider";
import { CodexProvider } from "./codex/provider";
import { emptyDiagnostics } from "./diagnostics";
import type { ProviderMetadata, ProviderStatus, UsageProvider } from "./provider";

export interface ProviderRuntimeConfiguration {
  enabled: boolean;
  sourceDirectory?: string;
}

export interface ProviderRegistration extends ProviderMetadata {
  create(configuration: ProviderRuntimeConfiguration): UsageProvider;
}

export class ProviderRegistry {
  private readonly registrations = new Map<ProviderId, ProviderRegistration>();

  constructor(registrations: readonly ProviderRegistration[] = []) {
    for (const registration of registrations) this.register(registration);
  }

  register(registration: ProviderRegistration): void {
    if (this.registrations.has(registration.id)) {
      throw new Error(`Provider already registered: ${registration.id}`);
    }
    this.registrations.set(registration.id, registration);
  }

  definitions(): ProviderMetadata[] {
    return [...this.registrations.values()].map(({ id, displayName, capabilities }) => ({
      id,
      displayName,
      capabilities: { ...capabilities },
    }));
  }

  definition(id: ProviderId): ProviderMetadata | undefined {
    const registration = this.registrations.get(id);
    return registration
      ? {
          id: registration.id,
          displayName: registration.displayName,
          capabilities: { ...registration.capabilities },
        }
      : undefined;
  }

  createProviders(
    configuration: ReadonlyMap<ProviderId, ProviderRuntimeConfiguration>,
  ): UsageProvider[] {
    const providers: UsageProvider[] = [];
    for (const registration of this.registrations.values()) {
      const providerConfiguration = configuration.get(registration.id) ?? { enabled: true };
      if (providerConfiguration.enabled) providers.push(registration.create(providerConfiguration));
    }
    return providers;
  }

  disabledStatuses(
    configuration: ReadonlyMap<ProviderId, ProviderRuntimeConfiguration>,
  ): ProviderStatus[] {
    return [...this.registrations.values()]
      .filter((registration) => configuration.get(registration.id)?.enabled === false)
      .map((registration) => ({
        ...registration,
        capabilities: { ...registration.capabilities },
        enabled: false,
        detected: false,
        dataFound: false,
        compatible: false,
        available: false,
        stale: false,
        error: false,
        message: `${registration.displayName} is disabled`,
        recordCount: 0,
        diagnostics: emptyDiagnostics(),
      }));
  }
}

export function createBuiltinProviderRegistry(): ProviderRegistry {
  return new ProviderRegistry([
    {
      id: "codex",
      displayName: "Codex",
      capabilities: CodexProvider.capabilities,
      create: (configuration) => new CodexProvider(configuration.sourceDirectory),
    },
    {
      id: "claude",
      displayName: "Claude Code",
      capabilities: ClaudeProvider.capabilities,
      create: (configuration) => new ClaudeProvider(configuration.sourceDirectory),
    },
  ]);
}
