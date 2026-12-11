
import pino from "pino";
import { createRequire } from "node:module";
import type { Handle } from "@sveltejs/kit";

const require = createRequire(import.meta.url);

const logger = pino({
    level: process.env.LOG_LEVEL ?? "info",

    ...(process.env.NODE_ENV !== "production" && {
        transport: {
            target: require.resolve("pino-pretty"),
            options: {
                colorize: true,
                translateTime: "SYS:standard",
            },
        },
    }),
});

export const requestLogger: Handle = async ({ event, resolve }) => {
    const start = performance.now();

    const response = await resolve(event);

    const duration = Math.round(performance.now() - start);

    logger.info({
        method: event.request.method,
        path: event.url.pathname,
        status: response.status,
        duration: `${duration}ms`,
        user: event.locals.auth?.user?.id ?? null,
        ip: event.getClientAddress(),
    });

    return response;
};

