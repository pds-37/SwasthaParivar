import { z } from "zod";

export const notificationSubscriptionSchema = z.object({
  subscription: z.object({
    endpoint: z.string().url().refine(value => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return url.protocol === "https:" && !url.port && !url.username && !url.password &&
        /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(url.hostname);
    }, "Unsupported push provider"),
    keys: z.object({
      auth: z.string().min(1),
      p256dh: z.string().min(1),
    }),
  }),
});

