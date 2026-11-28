import { z } from 'zod';
import { DISCOUNT_TYPES } from '../models/Invoice';
import { PAYMENT_METHODS } from '../models/Payment';

// Generating an invoice optionally applies ONE discount (flat amount or
// percentage) to the order's subtotal. The client-sent discountValue is only
// ever a proposal - billingService.ts re-validates it's non-negative and,
// once converted to an amount, re-clamps it so it can never exceed the
// order's subtotal (never trusting a client-sent discount AMOUNT beyond
// that). Split-by-item billing (an `itemIds` subset) is explicitly OUT of
// scope for this pass - see billingService.ts's `generateInvoice` doc
// comment - so this schema deliberately does not accept an itemIds field.
export const generateInvoiceSchema = z
  .object({
    discountType: z.enum(DISCOUNT_TYPES).optional(),
    discountValue: z.number().nonnegative('discountValue must not be negative').optional(),
  })
  .refine((data) => (data.discountType === undefined) === (data.discountValue === undefined), {
    message: 'discountType and discountValue must be provided together',
    path: ['discountValue'],
  })
  .refine((data) => data.discountType !== 'percentage' || data.discountValue === undefined || data.discountValue <= 100, {
    message: 'A percentage discount cannot exceed 100',
    path: ['discountValue'],
  });
export type GenerateInvoiceInput = z.infer<typeof generateInvoiceSchema>;

export const recordPaymentSchema = z.object({
  orderId: z.string().uuid('A valid orderId is required'),
  amount: z.number().positive('amount must be greater than 0'),
  method: z.enum(PAYMENT_METHODS),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const refundPaymentSchema = z.object({
  amount: z.number().positive('amount must be greater than 0'),
  reason: z.string().trim().min(1, 'reason is required').max(500),
});
export type RefundPaymentInput = z.infer<typeof refundPaymentSchema>;
