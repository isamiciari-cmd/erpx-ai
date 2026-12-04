import { describe, expect, it } from 'vitest';
import { adminUserSchema, companyInfoSchema, subscriptionSchema } from './registrationSchema';

describe('registration validation', () => {
  it('keeps the missing selections actionable', () => {
    const company = companyInfoSchema.safeParse({});
    const subscription = subscriptionSchema.safeParse({});
    expect(company.error?.issues.find(issue => issue.path[0] === 'companySize')?.message).toBe('Please select company size');
    expect(subscription.error?.issues.find(issue => issue.path[0] === 'plan')?.message).toBe('Please select a subscription plan');
  });

  it('requires a matching password and accepts the same complete form', () => {
    const admin = { fullName: 'Synthetic User', jobTitle: 'Manager', email: 'test@example.test',
      mobileNumber: '0500000000', password: 'Example9!', confirmPassword: 'Example9!' };
    expect(adminUserSchema.safeParse(admin).success).toBe(true);
    const mismatch = adminUserSchema.safeParse({ ...admin, confirmPassword: 'Different9!' });
    expect(mismatch.error?.issues.some(issue => issue.path[0] === 'confirmPassword')).toBe(true);
  });
});
