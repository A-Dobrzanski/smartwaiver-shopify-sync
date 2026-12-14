import { z } from "zod";

const addressSchema = z.object({
  line1: z.string().min(1),
  line2: z.string().optional(),
  country: z.string().min(1),
  city: z.string().min(1),
  state: z.string().min(1),
  postalCode: z.string().min(1)
});

const guardianSchema = z.object({
  firstName: z.string().min(1),
  middleName: z.string().optional(),
  lastName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  dob: z.string().optional(),
  relationship: z.string().optional(),
  emergencyContact: z.object({
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    phone: z.string().min(1)
  }).optional(),
  driversLicense: z.object({
    number: z.string().min(1),
    state: z.string().min(1)
  }).optional()
});

const minorSchema = z.object({
  firstName: z.string().min(1),
  middleName: z.string().optional(),
  lastName: z.string().min(1),
  phone: z.string().optional(),
  dob: z.string().optional(),
  address: addressSchema.optional()
});

export const createWaiverSchema = z.object({
  shopifyOrderGid: z.string().min(1),
  shopifyOrderNumericId: z.string().optional(),
  shopifyCustomerGid: z.string().optional(),
  guardian: guardianSchema,
  minors: z.array(minorSchema).min(1),
  customWaiverFields: z.record(z.string(), z.string()).optional(),
  customParticipantFields: z.record(z.string(), z.string()).optional(),
  customGuardianFields: z.record(z.string(), z.string()).optional()
});
