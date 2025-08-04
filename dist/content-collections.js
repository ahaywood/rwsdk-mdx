"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const zod_1 = require("zod");
const contentConfig = {
    collections: [
        {
            name: "posts",
            directory: "content/posts",
            include: "**/*.mdx",
            schema: zod_1.z.object({
                title: zod_1.z.string(),
                date: zod_1.z.coerce.date(),
                author: zod_1.z.string().optional(),
                protected: zod_1.z.boolean().optional(),
            }),
        },
    ],
};
exports.default = contentConfig;
//# sourceMappingURL=content-collections.js.map