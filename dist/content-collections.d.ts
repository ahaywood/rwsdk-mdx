import { z } from "zod";
declare const contentConfig: {
    collections: {
        name: string;
        directory: string;
        include: string;
        schema: z.ZodObject<{
            title: z.ZodString;
            date: z.ZodCoercedDate<unknown>;
            author: z.ZodOptional<z.ZodString>;
            protected: z.ZodOptional<z.ZodBoolean>;
        }, z.core.$strip>;
    }[];
};
export default contentConfig;
//# sourceMappingURL=content-collections.d.ts.map