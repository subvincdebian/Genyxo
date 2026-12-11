import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import * as https from "https";
import { AlertsService } from "../alerts/alerts.service";

const agent = new https.Agent({
  keepAlive: true,
  maxSockets: 10,
  timeout: 20000,
});
/** NOWPayments JWTs live 5 minutes; refresh a little early. */
const TOKEN_TTL_MS = 4 * 60 * 1000;

/** The fields of a NOWPayments payment that reconciliation relies on. */
export interface ProviderPayment {
  payment_id?: number | string | null;
  invoice_id?: number | string | null;
  payment_status?: string;
  price_amount?: number | string;
  price_currency?: string;
  order_id?: string | number | null;
  actually_paid?: number | string;
  pay_currency?: string;
  updated_at?: string;
  [key: string]: unknown;
}

/**
 * Read-only NOWPayments API calls used to reconcile orders whose webhook
 * never arrived. "Get payment status" needs only the API key; listing an
 * invoice's payments also needs a JWT from the dashboard login
 * (NOWPAYMENTS_EMAIL / NOWPAYMENTS_PASSWORD), per the NOWPayments API docs.
 */
@Injectable()
export class NowPaymentsClient {
  private readonly logger = new Logger(NowPaymentsClient.name);
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly alerts: AlertsService,
  ) {}

  /** https://api.nowpayments.io, taken from the invoice URL's origin. */
  private base(): string | null {
    const configured =
      this.config.get<string>("NOWPAYMENTS_API_BASE") ||
      this.config.get<string>("NOWPAYMENTS_API_URL") ||
      process.env.NOWPAYMENTS_API_URL;
    if (!configured) return null;
    try {
      const url = new URL(configured);
      return url.protocol === "https:" || url.hostname === "localhost"
        ? url.origin
        : null;
    } catch {
      return null;
    }
  }

  private apiKey(): string | null {
    return this.config.get<string>("NOWPAYMENTS_API_KEY") || null;
  }

  configured(): boolean {
    return Boolean(this.base() && this.apiKey());
  }

  /** Whether invoice lookups (orders that never got an IPN) are possible. */
  canListPayments(): boolean {
    return Boolean(
      this.configured() &&
      this.config.get<string>("NOWPAYMENTS_EMAIL") &&
      this.config.get<string>("NOWPAYMENTS_PASSWORD"),
    );
  }

  async getPayment(paymentId: string): Promise<ProviderPayment | null> {
    const base = this.base();
    const key = this.apiKey();
    if (!base || !key || !/^\d{1,20}$/.test(paymentId)) return null;
    const response = await axios.get<ProviderPayment>(
      `${base}/v1/payment/${paymentId}`,
      { headers: { "x-api-key": key }, httpsAgent: agent, timeout: 15000 },
    );
    return response.data && typeof response.data === "object"
      ? response.data
      : null;
  }

  async listInvoicePayments(invoiceId: string): Promise<ProviderPayment[]> {
    const base = this.base();
    const key = this.apiKey();
    if (!base || !key || !/^\d{1,20}$/.test(invoiceId)) return [];
    const token = await this.jwt(base);
    if (!token) return [];
    const response = await axios.get<{ data?: ProviderPayment[] }>(
      `${base}/v1/payment/`,
      {
        params: {
          invoiceId,
          limit: 50,
          page: 0,
          sortBy: "created_at",
          orderBy: "desc",
        },
        headers: { "x-api-key": key, Authorization: `Bearer ${token}` },
        httpsAgent: agent,
        timeout: 15000,
      },
    );
    return Array.isArray(response.data?.data) ? response.data.data : [];
  }

  private async jwt(base: string): Promise<string | null> {
    if (this.token && this.token.until > Date.now()) return this.token.value;
    const email = this.config.get<string>("NOWPAYMENTS_EMAIL");
    const password = this.config.get<string>("NOWPAYMENTS_PASSWORD");
    if (!email || !password) return null;
    try {
      const response = await axios.post<{ token?: string }>(
        `${base}/v1/auth`,
        { email, password },
        { httpsAgent: agent, timeout: 15000 },
      );
      const value = response.data?.token;
      if (typeof value !== "string" || !value) return null;
      this.token = { value, until: Date.now() + TOKEN_TTL_MS };
      return value;
    } catch {
      // Never log the response: it could echo credentials back.
      this.logger.error("NOWPayments login for reconciliation failed");
      void this.alerts.alert({
        key: "nowpayments-login",
        severity: "warning",
        title: "NOWPayments dashboard login for reconciliation failed",
        details: { fix: "Check NOWPAYMENTS_EMAIL / NOWPAYMENTS_PASSWORD" },
        windowMinutes: 6 * 60,
      });
      this.token = null;
      return null;
    }
  }
}
