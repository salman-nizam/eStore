import { z } from "zod";
export const reviewSchema = z.object({
  productId: z.string().uuid(),
  rating: z.number({ message: "Choose a star rating" }).int().min(1, "Choose a star rating").max(5, "Choose a star rating"),
  title: z.string().trim().max(100).default(""),
  body: z.string().trim().min(5, "Write at least a few words").max(2000, "Keep it under 2000 characters"),
});
export const hideSchema = z.object({ hidden: z.boolean(), reason: z.string().trim().max(200).nullish() });
