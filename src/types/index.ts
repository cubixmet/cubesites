import type { PricingRules, WalletGate } from "@/lib/billing";
// Core domain types for CuboSites. Money is always integer paise.

export type ID = string;
export type ISODate = string; // yyyy-mm-dd
export type ISODateTime = string;

export type Role = "owner" | "site_manager" | "staff";

export const PERMISSION_KEYS = [
  "viewSite",
  "viewFinancials",
  "createEntries",
  "editEntries",
  "manageItems",
  "uploadMedia",
  "reports",
  "manageStaffSites",
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type Permissions = Record<PermissionKey, boolean>;

export interface Account {
  id: ID;
  businessName: string;
  ownerName: string;
  phone: string;
  email: string;
  district: string;
  gstin?: string;
}

export interface User {
  id: ID;
  name: string;
  phone: string;
  email: string;
  role: Role;
  active: boolean;
  permissions: Permissions;
  siteIds: ID[];
  createdAt: ISODateTime;
}

export type SiteStatus = "active" | "completed" | "inactive";

export interface SiteStatusEvent {
  status: SiteStatus;
  at: ISODateTime;
  by: ID;
}

export interface Site {
  id: ID;
  name: string;
  primaryPhone: string;
  altPhone?: string;
  address?: string;
  status: SiteStatus;
  startDate: ISODate;
  statusHistory: SiteStatusEvent[];
  createdAt: ISODateTime;
}

export type ExpenseType = "materials" | "labour" | "equipment" | "other";
export type EntryType = ExpenseType | "payment";

export interface Item {
  id: ID;
  type: ExpenseType;
  name: string;
  normalized: string;
  createdAt: ISODateTime;
}

export interface Entry {
  id: ID;
  siteId: ID;
  type: EntryType;
  itemId?: ID;
  /** Snapshot of item name at save time — never rewritten by renames. */
  description: string;
  quantity?: number;
  unitPricePaise?: number;
  totalPaise: number;
  date: ISODate;
  attachmentIds: ID[];
  createdBy: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type AttachmentKind = "bill" | "photo";

export interface Attachment {
  id: ID;
  siteId: ID;
  entryId?: ID;
  kind: AttachmentKind;
  name: string;
  sizeBytes: number;
  src: string; // data URL (uploaded or generated placeholder)
  caption?: string;
  date: ISODate;
  createdBy: ID;
  createdAt: ISODateTime;
}

export interface ActivityLog {
  id: ID;
  actorId: ID;
  at: ISODateTime;
  action: "create" | "update" | "delete" | "deactivate" | "reactivate" | "complete" | "login";
  targetType:
    | "site"
    | "entry"
    | "item"
    | "staff"
    | "photo"
    | "invoice"
    | "settings"
    | "session"
    | "note"
    | "reminder"
    | "backup";
  targetId?: ID;
  siteId?: ID;
  summary: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface StorageSnapshot {
  date: ISODate;
  bytes: number;
}

export interface InvoiceLine {
  label: string;
  detail: string;
  amountPaise: number;
}

export type InvoiceStatus = "paid" | "due" | "pending_approval";

export interface Invoice {
  id: ID;
  number: string;
  periodStart: ISODate;
  periodEnd: ISODate;
  lines: InvoiceLine[];
  subtotalPaise: number;
  taxPaise: number;
  /** GST label/rate frozen on the invoice (from the tax rule in force when it was issued). */
  taxLabel?: string;
  taxRatePct?: number;
  totalPaise: number;
  status: InvoiceStatus;
  issuedAt: ISODateTime;
}

export interface BillingPayment {
  id: ID;
  invoiceId: ID;
  amountPaise: number;
  method: "online" | "bank_transfer" | "upi" | "cheque";
  reference: string;
  status: "approved" | "pending_approval" | "rejected";
  at: ISODateTime;
}

export type WalletFunding = "free" | "paid";
export interface WalletTransaction {
  id: ID;
  amountPaise: number;
  kind: "recharge" | "debit" | "adjustment";
  funding: WalletFunding;
  source: "admin" | "razorpay" | "system";
  note: string;
  reference: string;
  balanceAfterPaise: number;
  countsAsIncome: boolean;
  /** Charges only: base + GST = |amountPaise|. */
  basePaise?: number;
  taxPaise?: number;
  taxLabel?: string;
  at: ISODateTime;
}

export interface WalletState {
  balancePaise: number;
  paidRechargedPaise: number;
  freeRechargedPaise: number;
  transactions: WalletTransaction[];
}

export interface AppNotification {
  id: ID;
  title: string;
  body: string;
  at: ISODateTime;
  read: boolean;
}

export interface Note {
  id: ID;
  siteId?: ID;
  title: string;
  body: string;
  pinned: boolean;
  createdBy?: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Reminder {
  id: ID;
  siteId?: ID;
  title: string;
  body: string;
  dueAt: ISODateTime;
  done: boolean;
  notifiedAt?: ISODateTime;
  createdBy?: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type DriveStatus = "not_connected" | "connected" | "expired";

export interface BackupRecord {
  id: ID;
  at: ISODateTime;
  status: "success" | "failed" | "pending" | "running";
  note: string;
  jobType?: "scheduled" | "manual" | string;
  sizeBytes?: number;
}

export interface Settings {
  taxLabel: string;
  taxRatePct: number;
  showTaxBreakup: boolean;
  driveStatus: DriveStatus;
  driveEmail?: string;
  driveLastBackupAt?: ISODateTime;
  backups: BackupRecord[];
  notify: {
    dailySummary: boolean;
    paymentReceived: boolean;
    backupFailure: boolean;
    invoiceDue: boolean;
  };
}

export interface Preferences {
  lastSiteId?: ID;
}

export interface BillingCurrent {
  period: { start: ISODate; end: ISODate; remainingDays: number };
  activeSites: number;
  enabledStaff: number;
  totalUsers: number;
  avgMB: number;
  lines: InvoiceLine[];
  subtotalPaise: number;
  taxPaise: number;
  taxLabel: string;
  taxRatePct: number;
  totalPaise: number;
}

export interface DemoDB {
  version: number;
  account: Account;
  users: User[];
  sites: Site[];
  items: Item[];
  entries: Entry[];
  attachments: Attachment[];
  activity: ActivityLog[];
  storage: StorageSnapshot[];
  invoices: Invoice[];
  billingPayments: BillingPayment[];
  wallet: WalletState;
  /** Pricing version this workspace is billed on (from the API; defaults to current in demo mode). */
  pricing?: PricingRules;
  /** Low-balance / read-only state from the API. */
  walletStatus?: WalletGate;
  /** True when the server has Razorpay switched on. */
  onlineRecharge?: boolean;
  /** Server-computed running bill for this cycle (active-day proration + GST). */
  billingCurrent?: BillingCurrent;
  notes: Note[];
  reminders: Reminder[];
  notifications: AppNotification[];
  settings: Settings;
  prefs: Preferences;
}

export interface Session {
  userId: ID;
  startedAt: ISODateTime;
}
