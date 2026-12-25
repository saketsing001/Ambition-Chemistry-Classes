import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createServer, Server } from "node:http";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";

type Delivery = { phone: string; code: string; id: string; expiresAt: Date };
export abstract class OtpProvider {
  abstract send(message: Delivery): Promise<void>;
  discard(_id: string) {}
}

// A separate loopback-only HTML mailbox. No OTP endpoint on the API server.
export class LocalInbox
  extends OtpProvider
  implements OnModuleInit, OnModuleDestroy
{
  private server?: Server;
  private key = randomBytes(32);
  private messages = new Map<
    string,
    { suffix: string; expires: number; reveal: () => string }
  >();

  async onModuleInit() {
    const port = Number(process.env.OTP_INBOX_PORT || 4001);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw Error("Invalid inbox port");
    const server = (this.server = createServer((req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      );
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.setHeader("Referrer-Policy", "no-referrer");
      const site = req.headers["sec-fetch-site"];
      if (
        req.method !== "GET" ||
        req.url !== "/" ||
        req.headers.host !== "127.0.0.1:" + port ||
        (site && site !== "none" && site !== "same-origin") ||
        req.headers.origin
      ) {
        res.writeHead(403).end();
        return;
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      const rows = [...this.messages.values()]
        .filter((m) => m.expires > Date.now())
        .reverse()
        .map(
          (m) =>
            "<li>Ending " +
            m.suffix +
            " &mdash; <strong>" +
            m.reveal() +
            "</strong> &mdash; expires " +
            new Date(m.expires).toISOString() +
            "</li>",
        );
      res.end(
        "<!doctype html><title>Local OTP inbox</title><h1>Development OTP inbox</h1>" +
          "<p>Refresh for new codes. Only fictional test numbers are supported.</p><ul>" +
          rows.join("") +
          "</ul>",
      );
    }));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  }

  async send({ phone, code, id, expiresAt }: Delivery) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const data = Buffer.concat([cipher.update(code), cipher.final()]);
    const tag = cipher.getAuthTag();
    this.messages.set(id, {
      suffix: phone.slice(-4),
      expires: expiresAt.getTime(),
      reveal: () => {
        const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([
          decipher.update(data),
          decipher.final(),
        ]).toString();
      },
    });
    setTimeout(
      () => this.discard(id),
      Math.max(0, expiresAt.getTime() - Date.now()),
    ).unref();
  }

  discard(id: string) {
    this.messages.delete(id);
  }
  onModuleDestroy() {
    this.messages.clear();
    this.server?.close();
  }
}

class SmsGateway extends OtpProvider {
  constructor(
    private url: URL,
    private apiKey: string,
  ) {
    super();
  }

  async send({ phone, code, id, expiresAt }: Delivery) {
    const response = await fetch(this.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        authorization: "Bearer " + this.apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({ phone, code, id, expiresAt }),
    });
    await response.body?.cancel();
    if (!response.ok) throw Error("Delivery failed");
  }
}

@Injectable()
export class AuthConfig {
  readonly mode = process.env.OTP_PROVIDER || "disabled";
  readonly key = process.env.AUTH_SECRET || "";
  readonly ttl = Number(process.env.OTP_EXPIRY_SECONDS || 300);
  readonly cooldown = Number(process.env.OTP_RESEND_SECONDS || 60);
  readonly attempts = Number(process.env.OTP_MAX_ATTEMPTS || 5);
  readonly sessionMinutes = Number(process.env.SESSION_MINUTES || 30);

  provider(): OtpProvider {
    if (this.mode === "disabled")
      return new (class extends OtpProvider {
        async send() {
          throw Error("OTP disabled");
        }
      })();
    if (
      !process.env.DATABASE_URL ||
      !/^[a-f0-9]{64}$/i.test(this.key) ||
      ![
        [this.ttl, 600],
        [this.cooldown, 600],
        [this.attempts, 5],
        [this.sessionMinutes, 60],
      ].every(([v, max]) => Number.isInteger(v) && v >= 1 && v <= max)
    )
      throw Error("Invalid auth configuration");
    if (this.mode === "local") {
      const db = new URL(process.env.DATABASE_URL);
      if (
        !["development", "test"].includes(process.env.NODE_ENV || "") ||
        db.protocol !== "postgresql:" ||
        db.hostname !== "127.0.0.1" ||
        db.search ||
        !(db.pathname === "/ambition_dev" || /^\/ambition_auth_test_[0-9a-f]{16}$/.test(db.pathname))
      )
        throw Error("Local inbox requires local development database");
      return new LocalInbox();
    }
    if (
      this.mode === "sms" &&
      process.env.SMS_GATEWAY_URL &&
      process.env.SMS_API_KEY
    ) {
      const url = new URL(process.env.SMS_GATEWAY_URL);
      if (url.protocol === "https:" && !url.username && !url.password)
        return new SmsGateway(url, process.env.SMS_API_KEY);
    }
    throw Error("Invalid OTP provider configuration");
  }
}
