"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const promises_1 = require("fs/promises");
const path_1 = require("path");
const mdx_1 = require("@mdx-js/mdx");
const gray_matter_1 = __importDefault(require("gray-matter"));
const rehype_expressive_code_1 = __importDefault(require("rehype-expressive-code"));
// Dynamic import of user's content-collections config
async function loadContentConfig() {
    try {
        const configPath = (0, path_1.join)(process.cwd(), "content-collections.ts");
        const config = await Promise.resolve(`${configPath}`).then(s => __importStar(require(s)));
        return config.default;
    }
    catch (error) {
        console.error("Could not load content-collections.ts:", error);
        return null;
    }
}
async function generateContentCollections() {
    // Load user's content config
    const contentConfig = await loadContentConfig();
    if (!contentConfig) {
        return;
    }
    const outputDir = (0, path_1.join)(process.cwd(), ".content-collections/generated");
    const mdxOutputDir = (0, path_1.join)(outputDir, "mdx");
    // Ensure output directories exist
    await (0, promises_1.mkdir)(outputDir, { recursive: true });
    await (0, promises_1.mkdir)(mdxOutputDir, { recursive: true });
    // Get collections from config
    const collections = contentConfig.collections;
    const imports = [];
    const exports = [];
    // Dynamic collection data - each collection gets its own array
    const collectionData = {};
    const collectionImports = {};
    const collectionExports = {};
    const componentMaps = {};
    for (const collection of collections) {
        const { name, directory, include, transform, schema } = collection;
        // Initialize collection arrays
        collectionData[name] = [];
        collectionImports[name] = [];
        collectionExports[name] = [];
        componentMaps[name] = {};
        // Resolve directory path
        const contentDir = (0, path_1.join)(process.cwd(), directory);
        try {
            const files = await (0, promises_1.readdir)(contentDir);
            const mdxFiles = files.filter((file) => {
                // Convert glob pattern to regex - handle both string and array
                const includePattern = Array.isArray(include) ? include[0] : include;
                // Simple approach: check if file ends with .mdx or .md
                const isMdx = file.endsWith(".mdx") || file.endsWith(".md");
                return isMdx;
            });
            for (const file of mdxFiles) {
                const filePath = (0, path_1.join)(contentDir, file);
                const content = await (0, promises_1.readFile)(filePath, "utf8");
                const { data, content: mdxContent } = (0, gray_matter_1.default)(content);
                // Validate data against schema if provided
                if (schema) {
                    try {
                        // Cast schema to Zod schema for validation
                        schema.parse(data);
                    }
                    catch (error) {
                        console.warn(`Schema validation failed for ${file}:`, error);
                        continue;
                    }
                }
                // Compile MDX to React component
                const expressiveCodeConfig = {
                    // Get configuration from content-collections config or use defaults
                    theme: contentConfig?.expressiveCode?.theme || "github-dark",
                    frames: {
                        showCopyButton: contentConfig?.expressiveCode?.showCopyButton ?? true,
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
                const compiled = String(await (0, mdx_1.compile)(mdxContent, {
                    jsx: true,
                    outputFormat: "program",
                    providerImportSource: "@mdx-js/react",
                    rehypePlugins: [
                        // Add expressive-code plugin with configurable options
                        [rehype_expressive_code_1.default, expressiveCodeConfig],
                    ],
                }));
                const slug = (0, path_1.basename)(file, (0, path_1.extname)(file));
                const componentName = slug.replace(/[^a-zA-Z0-9]/g, "_");
                // Extract component imports from the original MDX content
                const componentImports = [];
                const importRegex = /import\s+\{([^}]+)\}\s+from\s+["']@\/([^"']+)["'];?/g;
                let match;
                const usedComponents = new Set();
                while ((match = importRegex.exec(mdxContent)) !== null) {
                    const componentNames = match[1].split(",").map((name) => name.trim());
                    const componentPath = match[2];
                    for (const componentName of componentNames) {
                        usedComponents.add(componentName);
                        // Convert @/ path to relative path from generated location
                        // The generated file is at .content-collections/generated/mdx/{collection}/{component}.tsx
                        // We need to go up to the project root and then to the source file
                        const relativePath = `../../../../src/${componentPath}`;
                        componentImports.push(`import { ${componentName} } from '${relativePath}'`);
                    }
                }
                // Create component file in MDX registry structure
                const componentCode = `// @ts-nocheck
import * as React from 'react'
${componentImports.join("\n")}

${compiled
                    .replace("export default function MDXContent", "function MDXContent")
                    .replace('import {useMDXComponents as _provideComponents} from "@mdx-js/react";', "")
                    .replace(/_provideComponents\(\)/g, "{}")
                    .replace(/import\s+\{[^}]*\}\s+from\s+["']@\/[^"']*["'];?\s*/g, "")}

export default MDXContent
`;
                // Create collection subdirectory in MDX registry
                const collectionDir = (0, path_1.join)(mdxOutputDir, name);
                await (0, promises_1.mkdir)(collectionDir, { recursive: true });
                const componentPath = (0, path_1.join)(collectionDir, `${componentName}.tsx`);
                await (0, promises_1.writeFile)(componentPath, componentCode);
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
                        transformed = await transform(document, {});
                    }
                    catch (error) {
                        console.warn(`Transform failed for ${file}:`, error);
                        transformed = { ...data, slug, component: componentName };
                    }
                }
                else {
                    transformed = { ...data, slug, component: componentName };
                }
                collectionData[name].push(transformed);
                componentMaps[name][slug] = componentName;
                collectionImports[name].push(`import ${componentName} from './${name}/${componentName}'`);
                collectionExports[name].push(`export { default as ${componentName} } from './${name}/${componentName}'`);
            }
        }
        catch (error) {
            console.error(`Error processing collection ${name}:`, error);
        }
    }
    // Sort each collection by date (only if date property exists)
    for (const [collectionName, items] of Object.entries(collectionData)) {
        items.sort((a, b) => {
            // Check if items have date property and it's a valid date
            const aDate = a.date;
            const bDate = b.date;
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
        .map((collection) => {
        const { name } = collection;
        const collectionName = name.slice(0, 1).toUpperCase() + name.slice(1);
        return `export interface ${collectionName}Data {\n  [key: string]: any\n}`;
    })
        .join("\n\n");
    // Generate dynamic exports for each collection
    const collectionExportsCode = Object.entries(collectionData)
        .map(([collectionName, items]) => {
        const collectionNameUpper = collectionName.slice(0, 1).toUpperCase() + collectionName.slice(1);
        const componentMap = componentMaps[collectionName];
        // Get the schema for this collection to determine which helpers to generate
        const collection = collections.find((c) => c.name === collectionName);
        const schema = collection?.schema;
        // Generate helpers based on actual schema properties
        const helpers = [];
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
        return `export const all${collectionNameUpper} = ${JSON.stringify(items, null, 2)} as const

export const ${collectionName}ComponentMap = ${JSON.stringify(componentMap, null, 2)} as const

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
        .flatMap(([collectionName, map]) => Object.entries(map).map(([slug, componentName]) => `    case '${componentName}': return ${componentName}`))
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
        const collectionNameUpper = name.slice(0, 1).toUpperCase() + name.slice(1);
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
        const collectionNameUpper = name.slice(0, 1).toUpperCase() + name.slice(1);
        return collectionNameUpper;
    })
        .join(" | ")}

${Object.values(collectionExports).flat().join("\n")}
`;
    await (0, promises_1.writeFile)((0, path_1.join)(outputDir, "index.ts"), indexContent);
    await (0, promises_1.writeFile)((0, path_1.join)(mdxOutputDir, "index.ts"), mdxIndexContent);
}
generateContentCollections().catch(console.error);
//# sourceMappingURL=index.js.map