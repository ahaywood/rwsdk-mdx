import { defineCollection, defineConfig } from "@content-collections/core";
import { z } from "zod";
import fs from "node:fs";
import { ExpressiveCodeTheme } from "rehype-expressive-code";

// Load the JSONC theme file properly
const cobaltThemeJsonc = fs.readFileSync(
  "./src/blog/theme/cobalt.jsonc",
  "utf-8"
);
const cobaltTheme = ExpressiveCodeTheme.fromJSONString(cobaltThemeJsonc);

const posts = defineCollection({
  name: "posts",
  directory: "./src/blog/content/",
  include: "*.{md,mdx}",
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    date: z.coerce.date(),
    author: z.string(),
    protected: z.boolean().optional(),
  }),
});

export default defineConfig({
  collections: [posts],
  expressiveCode: {
    theme: cobaltTheme,
    showCopyButton: true,
    themes: [cobaltTheme],
    frames: {
      showCopyButton: true,
    },
    shiki: {
      themes: [cobaltTheme],
    },
  },
});
