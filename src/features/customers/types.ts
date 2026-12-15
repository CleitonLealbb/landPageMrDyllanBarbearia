import type { createCustomerServices } from "@/lib/customers/services";
export type CustomerProfile = Awaited<
  ReturnType<ReturnType<typeof createCustomerServices>["list"]>
>["items"][number];
export type CustomerDetail = Awaited<
  ReturnType<ReturnType<typeof createCustomerServices>["detail"]>
>;
export type CustomerPage = Awaited<
  ReturnType<ReturnType<typeof createCustomerServices>["list"]>
>;
