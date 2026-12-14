export interface Address {
  line1: string;
  line2?: string;
  country: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface Guardian {
  firstName: string;
  middleName?: string;
  lastName: string;
  email: string;
  phone?: string;
  dob?: string;
  relationship?: string;
  emergencyContact?: {
    firstName: string;
    lastName: string;
    phone: string;
  };
  driversLicense?: {
    number: string;
    state: string;
  };
}

export interface Minor {
  firstName: string;
  middleName?: string;
  lastName: string;
  phone?: string;
  dob?: string;
  address?: Address;
}

export interface CreateWaiverInput {
  shopifyOrderGid: string;
  shopifyOrderNumericId?: string;
  shopifyCustomerGid?: string;
  guardian: Guardian;
  minors: Minor[];
  customWaiverFields?: Record<string, string>;
  customParticipantFields?: Record<string, string>;
  customGuardianFields?: Record<string, string>;
}
