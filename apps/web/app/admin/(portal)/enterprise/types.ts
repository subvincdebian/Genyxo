export type TabId = 'identity' | 'policies' | 'apikeys' | 'siem' | 'budgets';

export type DlpMode = 'off' | 'audit' | 'mask' | 'block';

export interface PolicyRule {
  id: string;
  effect: 'ALLOW' | 'DENY';
  resource: string;
  action: string;
  condition: string;
  enabled: boolean;
}

export interface EnterpriseApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  status: 'active' | 'rotating' | 'revoked';
}

export interface DepartmentBudget {
  id: string;
  department: string;
  monthlyLimitUsd: number;
  currentSpendUsd: number;
  alertThresholdPct: number;
  hardCap: boolean;
  rpmLimit: number;
  tpmLimit: number;
}

export interface SiemConfig {
  provider: 'splunk_hec' | 'datadog' | 'aws_s3' | 'webhook';
  endpointUrl: string;
  format: 'JSONL' | 'CEF' | 'OCSF';
  authHeader: string;
  enabled: boolean;
  events: string[];
}

export interface EnterpriseSettings {
  dlpMode: DlpMode;
  dlpCategories: string[];
  siem: SiemConfig;
  budgets: DepartmentBudget[];
}

export type NotifyFn = (kind: 'ok' | 'err', text: string) => void;

export const DEFAULT_SIEM_CONFIG: SiemConfig = {
  provider: 'splunk_hec',
  endpointUrl: '',
  format: 'JSONL',
  authHeader: '',
  enabled: false,
  events: ['auth.sso', 'dlp.redaction', 'policy.deny', 'apikey.rotate', 'budget.exceeded'],
};

export const DEFAULT_ENTERPRISE_SETTINGS: EnterpriseSettings = {
  dlpMode: 'mask',
  dlpCategories: ['api_keys', 'credit_cards', 'ssn_pii', 'private_keys'],
  siem: DEFAULT_SIEM_CONFIG,
  budgets: [],
};
