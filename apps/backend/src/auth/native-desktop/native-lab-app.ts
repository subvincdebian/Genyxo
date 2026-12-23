import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import type { FastifyInstance } from "fastify";
import {
  LAB_ORIGIN,
  registerNativeLabBrowser,
  type BrowserLabOptions,
} from "./native-lab-browser";
import { NativeDesktopAuthModule } from "./native-http.module";
import type { Principal } from "./native-login";

export type RegisterLabRoutes = (
  app: FastifyInstance,
  verifyNativeBearer: (token: string) => Promise<Principal | null>,
) => void | Promise<void>;

export async function createNativeLabApp(
  adapter: FastifyAdapter,
  options: BrowserLabOptions,
  extra?: RegisterLabRoutes,
): Promise<NestFastifyApplication> {
  @Module({
    imports: [
      NativeDesktopAuthModule.register({
        nativeAuth: true,
        transportOnly: true,
        consentOrigin: LAB_ORIGIN,
        identity: options.identity,
        sessions: options.sessions,
        codes: options.codes,
      }),
    ],
  })
  class DisposableNativeLab {}

  const app = await NestFactory.create<NestFastifyApplication>(
    DisposableNativeLab,
    adapter,
    { logger: false, abortOnError: false },
  );
  try {
    const instance = adapter.getInstance<FastifyInstance>();
    registerNativeLabBrowser(instance, options);
    if (extra)
      await extra(instance, (token) =>
        options.identity.fromNativeBearer(token),
      );
    return app;
  } catch (err) {
    await (app as INestApplication).close();
    throw err;
  }
}
