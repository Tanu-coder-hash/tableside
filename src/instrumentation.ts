import type { Instrumentation } from 'next';

export async function register() {
  if (process.env.SENTRY_DSN && process.env.NEXT_RUNTIME === 'nodejs') {
    const Sentry = await import('@sentry/nextjs');
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      maxBreadcrumbs: 0,
      beforeSend(event) {
        delete event.request;
        delete event.user;
        return event;
      },
    });
  }
}
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (process.env.SENTRY_DSN && process.env.NEXT_RUNTIME === 'nodejs') {
    const Sentry = await import('@sentry/nextjs');
    await Sentry.captureRequestError(...args);
  }
};
