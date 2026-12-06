import { readFileSync } from 'node:fs';
import type { TenantConfig } from '../src/config';
export const sunline = (): TenantConfig => JSON.parse(readFileSync(new URL('../tenants/sunline-turf.json', import.meta.url), 'utf8'));
export const example = (): TenantConfig => JSON.parse(readFileSync(new URL('../tenants/example.json', import.meta.url), 'utf8'));
