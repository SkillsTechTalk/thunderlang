import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";
import { ARTICLES_SITEMAP_URL } from "@/lib/articles";

/**
 * People and search are welcome; collecting the site to train AI models is not.
 * Search engines and AI search tools that link back (OAI-SearchBot, ChatGPT-User,
 * Claude-User, PerplexityBot) stay allowed. Google-Extended and Applebot-Extended
 * keep the site in Google and Apple search while opting out of model training.
 * The firewall enforces the same list for crawlers that ignore this file.
 */
export const TRAINING_CRAWLERS = [
  "GPTBot",
  "ClaudeBot",
  "anthropic-ai",
  "CCBot",
  "Google-Extended",
  "Applebot-Extended",
  "Bytespider",
  "meta-externalagent",
  "FacebookBot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "Diffbot",
  "AI2Bot",
  "Amazonbot",
  "MJ12bot",
  "img2dataset",
  "Timpibot",
  "ImagesiftBot",
  "omgili",
  "PanguBot",
  "Webzio-Extended",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/"],
      },
      {
        userAgent: TRAINING_CRAWLERS,
        disallow: "/",
      },
    ],
    sitemap: [absoluteUrl("/sitemap.xml"), ARTICLES_SITEMAP_URL],
    host: absoluteUrl("/"),
  };
}
