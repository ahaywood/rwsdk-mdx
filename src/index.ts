import { readdir, readFile, writeFile, mkdir } from "fs/promises";
import { join, basename, extname } from "path";
import { compile } from "@mdx-js/mdx";
import matter from "gray-matter";
import { z } from "zod";
import rehypeExpressiveCode from "rehype-expressive-code";

// Dynamic import of user's content-collections config
async function loadContentConfig() {
  try {
    const configPath = join(process.cwd(), "content-collections.ts");
    const config = await import(configPath);
    return config.default;
  } catch (error) {
    console.error("Could not load content-collections.ts:", error);
    return null;
  }
}

// Extract types from Zod schemas
type ExtractZodType<T> = T extends z.ZodType<infer U> ? U : never;

// Generate types from collections
type CollectionTypes = {
  [K in any]: any & {
    slug: string;
    component: string;
  };
};

// Union type of all possible document types
type AnyDocument = any;

async function generateContentCollections() {
  // Load user's content config
  const contentConfig = await loadContentConfig();
  if (!contentConfig) {
    return;
  }

  const outputDir = join(process.cwd(), ".content-collections/generated");
  const mdxOutputDir = join(outputDir, "mdx");

  // Ensure output directories exist
  await mkdir(outputDir, { recursive: true });
  await mkdir(mdxOutputDir, { recursive: true });

  // Get collections from config
  const collections = contentConfig.collections;
  const imports: string[] = [];
  const exports: string[] = [];

  // Dynamic collection data - each collection gets its own array
  const collectionData: Record<string, AnyDocument[]> = {};
  const collectionImports: Record<string, string[]> = {};
  const collectionExports: Record<string, string[]> = {};
  const componentMaps: Record<string, Record<string, string>> = {};

  for (const collection of collections as any[]) {
    const { name, directory, include, transform, schema } = collection as any;

    // Initialize collection arrays
    collectionData[name] = [];
    collectionImports[name] = [];
    collectionExports[name] = [];
    componentMaps[name] = {};

    // Resolve directory path
    const contentDir = join(process.cwd(), directory);

    try {
      const files = await readdir(contentDir);
      const mdxFiles = files.filter((file) => {
        // Convert glob pattern to regex - handle both string and array
        const includePattern = Array.isArray(include) ? include[0] : include;

        // Simple approach: check if file ends with .mdx or .md
        const isMdx = file.endsWith(".mdx") || file.endsWith(".md");
        return isMdx;
      });

      for (const file of mdxFiles) {
        const filePath = join(contentDir, file);
        const content = await readFile(filePath, "utf8");
        const { data, content: mdxContent } = matter(content);

        // Validate data against schema if provided
        if (schema) {
          try {
            // Cast schema to Zod schema for validation
            (schema as z.ZodSchema).parse(data);
          } catch (error) {
            console.warn(`Schema validation failed for ${file}:`, error);
            continue;
          }
        }

        // Compile MDX to React component
        const expressiveCodeConfig = {
          // Get configuration from content-collections config or use defaults
          theme: contentConfig?.expressiveCode?.theme || "github-dark",
          frames: {
            showCopyButton:
              contentConfig?.expressiveCode?.showCopyButton ?? true,
            ...contentConfig?.expressiveCode?.frames,
          },
          shiki: {
            themes: contentConfig?.expressiveCode?.themes || [
              "github-dark",
              "github-light",
            ],
            ...contentConfig?.expressiveCode?.shiki,
          },
          ...contentConfig?.expressiveCode,
        };

        const compiled = String(
          await compile(mdxContent, {
            jsx: true,
            outputFormat: "program",
            providerImportSource: "@mdx-js/react",
            rehypePlugins: [
              // Add expressive-code plugin with configurable options
              [rehypeExpressiveCode, expressiveCodeConfig],
            ],
          })
        );

        const slug = basename(file, extname(file));
        const componentName = slug.replace(/[^a-zA-Z0-9]/g, "_");

        // Extract component imports from the original MDX content
        const componentImports: string[] = [];
        const importRegex =
          /import\s+\{([^}]+)\}\s+from\s+["']@\/([^"']+)["'];?/g;
        let match;
        const usedComponents = new Set<string>();

        while ((match = importRegex.exec(mdxContent)) !== null) {
          const componentNames = match[1].split(",").map((name) => name.trim());
          const componentPath = match[2];

          for (const componentName of componentNames) {
            usedComponents.add(componentName);
            // Convert @/ path to relative path from generated location
            // The generated file is at .content-collections/generated/mdx/{collection}/{component}.tsx
            // We need to go up to the project root and then to the source file
            const relativePath = `../../../../src/${componentPath}`;
            componentImports.push(
              `import { ${componentName} } from '${relativePath}'`
            );
          }
        }

        // Create component file in MDX registry structure
        const componentCode = `// @ts-nocheck
import * as React from 'react'
${componentImports.join("\n")}

${compiled
  .replace("export default function MDXContent", "function MDXContent")
  .replace(
    'import {useMDXComponents as _provideComponents} from "@mdx-js/react";',
    ""
  )
  .replace(/_provideComponents\(\)/g, "{}")
  .replace(/import\s+\{[^}]*\}\s+from\s+["']@\/[^"']*["'];?\s*/g, "")}

export default MDXContent
`;

        // Create collection subdirectory in MDX registry
        const collectionDir = join(mdxOutputDir, name);
        await mkdir(collectionDir, { recursive: true });

        const componentPath = join(collectionDir, `${componentName}.tsx`);
        await writeFile(componentPath, componentCode);

        // Create document object for transform
        const document = {
          ...data,
          protected: data.protected || undefined,
          _meta: {
            path: file,
            slug,
          },
        };

        // Apply transform if provided
        let transformed;
        if (transform) {
          try {
            transformed = await (transform as any)(document, {});
          } catch (error) {
            console.warn(`Transform failed for ${file}:`, error);
            transformed = { ...data, slug, component: componentName };
          }
        } else {
          transformed = { ...data, slug, component: componentName };
        }

        collectionData[name].push(transformed as AnyDocument);
        componentMaps[name][slug] = componentName;
        collectionImports[name].push(
          `import ${componentName} from './${name}/${componentName}'`
        );
        collectionExports[name].push(
          `export { default as ${componentName} } from './${name}/${componentName}'`
        );
      }
    } catch (error) {
      console.error(`Error processing collection ${name}:`, error);
    }
  }

  // Sort each collection by date (only if date property exists)
  for (const [collectionName, items] of Object.entries(collectionData)) {
    items.sort((a, b) => {
      // Check if items have date property and it's a valid date
      const aDate = (a as any).date;
      const bDate = (b as any).date;

      if (aDate && bDate) {
        const dateA = aDate instanceof Date ? aDate : new Date(aDate);
        const dateB = bDate instanceof Date ? bDate : new Date(bDate);
        return dateB.getTime() - dateA.getTime();
      }
      return 0;
    });
  }

  // Generate type definitions from schemas
  const typeDefinitions = collections
    .map((collection: any) => {
      const { name } = collection;
      const collectionName = name.slice(0, 1).toUpperCase() + name.slice(1);
      return `export interface ${collectionName}Data {\n  [key: string]: any\n}`;
    })
    .join("\n\n");

  // Generate dynamic exports for each collection
  const collectionExportsCode = Object.entries(collectionData)
    .map(([collectionName, items]) => {
      const collectionNameUpper =
        collectionName.slice(0, 1).toUpperCase() + collectionName.slice(1);
      const componentMap = componentMaps[collectionName];

      // Get the schema for this collection to determine which helpers to generate
      const collection = collections.find(
        (c: any) => c.name === collectionName
      );
      const schema = collection?.schema as z.ZodSchema;

      // Generate helpers based on actual schema properties
      const helpers: string[] = [];

      // Always generate slug helper
      helpers.push(`export function get${collectionNameUpper}BySlug(slug: string): ${collectionNameUpper} | undefined {
  return all${collectionNameUpper}.find(item => item.slug === slug)
}`);

      // Generate author helper
      helpers.push(`export function get${collectionNameUpper}ByAuthor(author: string): ${collectionNameUpper}[] {
  return all${collectionNameUpper}.filter(item => item.author === author)
}`);

      // Generate date helper
      helpers.push(`export function get${collectionNameUpper}ByDateRange(start: Date, end: Date): ${collectionNameUpper}[] {
  return all${collectionNameUpper}.filter(item => {
    const itemDate = item.date instanceof Date ? item.date : new Date(item.date)
    return itemDate >= start && itemDate <= end
  })
}`);

      return `export const all${collectionNameUpper} = ${JSON.stringify(
        items,
        null,
        2
      )} as const

export const ${collectionName}ComponentMap = ${JSON.stringify(
        componentMap,
        null,
        2
      )} as const

export type ${collectionNameUpper} = typeof all${collectionNameUpper}[number]

export type ${collectionNameUpper}ComponentMap = typeof ${collectionName}ComponentMap

// Type-safe helper functions for ${collectionName}
${helpers.join("\n\n")}`;
    })
    .join("\n\n");

  // Generate the main getEntry function for MDX registry
  const getEntryFunction = `
// Get a single entry from a collection (similar to Astro's getEntry)
export function getEntry(collectionName: string, slug: string) {
  const componentMap = allComponentMaps[collectionName as keyof typeof allComponentMaps]
  if (!componentMap) return null

  const componentName = componentMap[slug as keyof typeof componentMap]
  if (!componentName) return null

  switch (componentName) {
${Object.entries(componentMaps)
  .flatMap(([collectionName, map]) =>
    Object.entries(map).map(
      ([slug, componentName]) =>
        `    case '${componentName}': return ${componentName}`
    )
  )
  .join("\n")}
    default: return null
  }
}

// Get all entries from a collection
export function getCollection(collectionName: string) {
  return allCollections[collectionName as keyof typeof allCollections] || []
}

// Type-safe getEntry with collection-specific overloads
export function getEntryTyped<T extends keyof typeof allCollections>(
  collectionName: T,
  slug: string
): T extends 'posts' ? Posts | null : T extends 'docs' ? Docs | null : any {
  const entries = getCollection(collectionName)
  return entries.find(entry => entry.slug === slug) || null
}`;

  // Generate main index file with content collections
  const indexContent = `// @ts-nocheck
// Auto-generated content collection
import { z } from 'zod'

${typeDefinitions}

${Object.values(collectionImports).flat().join("\n")}

${collectionExportsCode}

// All collections combined
export const allCollections = {
${Object.entries(collectionData)
  .map(([name, items]) => {
    const collectionNameUpper = name.slice(0, 1).toUpperCase() + name.slice(1);
    return `  ${name}: all${collectionNameUpper}`;
  })
  .join(",\n")}
} as const

export const allComponentMaps = {
${Object.entries(componentMaps)
  .map(([name, map]) => {
    return `  ${name}: ${name}ComponentMap`;
  })
  .join(",\n")}
} as const

// Combined type for all documents
export type AnyDocument = ${Object.keys(collectionData)
    .map((name) => {
      const collectionNameUpper =
        name.slice(0, 1).toUpperCase() + name.slice(1);
      return collectionNameUpper;
    })
    .join(" | ")}

${Object.values(collectionExports).flat().join("\n")}
`;

  // Generate MDX registry index file
  const mdxIndexContent = `// @ts-nocheck
// Auto-generated MDX registry
import { z } from 'zod'

${typeDefinitions}

${Object.values(collectionImports).flat().join("\n")}

${collectionExportsCode}

${getEntryFunction}

// All collections combined
export const allCollections = {
${Object.entries(collectionData)
  .map(([name, items]) => {
    const collectionNameUpper = name.slice(0, 1).toUpperCase() + name.slice(1);
    return `  ${name}: all${collectionNameUpper}`;
  })
  .join(",\n")}
} as const

export const allComponentMaps = {
${Object.entries(componentMaps)
  .map(([name, map]) => {
    return `  ${name}: ${name}ComponentMap`;
  })
  .join(",\n")}
} as const

// Combined type for all documents
export type AnyDocument = ${Object.keys(collectionData)
    .map((name) => {
      const collectionNameUpper =
        name.slice(0, 1).toUpperCase() + name.slice(1);
      return collectionNameUpper;
    })
    .join(" | ")}

${Object.values(collectionExports).flat().join("\n")}
`;

  await writeFile(join(outputDir, "index.ts"), indexContent);
  await writeFile(join(mdxOutputDir, "index.ts"), mdxIndexContent);
}

generateContentCollections().catch(console.error);
