/** English strings — the source of truth for the dictionary shape. hi.ts must provide every key. */
export const en = {
  meta: { langName: 'English', switchTo: 'हिंदी', switchLabel: 'Switch to Hindi' },

  nav: {
    product: 'Product',
    how: 'How it works',
    who: "Who it's for",
    pricing: 'Pricing',
    login: 'Login',
    bookPilot: 'Book a pilot',
    menu: 'Menu',
    close: 'Close',
    openApp: 'Open app',
  },

  hero: {
    eyebrow: 'For MSMEs in Uttar Pradesh · Kanpur and Lucknow first',
    title: 'Energy and carbon data your buyers and verifiers can trust.',
    sub: 'Upload your bills or connect Tally. Carbonseed turns them into energy insights, CBAM-ready emissions per tonne, and an audit trail your verifier can check.',
    ctaPrimary: 'Book a pilot',
    ctaSecondary: 'See how it works',
    noHardware: 'No new meters or hardware. Works with the documents you already have.',
    trailTitle: 'Audit trail',
    trailItems: [
      'UPPCL bill uploaded from phone',
      'Values extracted, confidence shown per field',
      'Approved by compliance officer, edits with reasons',
      'Calculation run locked with factor versions',
      'Verification pack shared with SHA-256 manifest',
    ],
    trailHash: 'chain verified',
  },

  how: {
    label: 'How it works',
    title: 'From a pile of bills to numbers you can defend',
    steps: [
      {
        title: 'Upload',
        body: 'Photograph or upload electricity bills (UPPCL first), fuel, coal, diesel and gas invoices, Tally exports or meter CSVs.',
      },
      {
        title: 'Review',
        body: 'AI reads each document. A person checks every value against the document before it is used. Every edit needs a reason.',
      },
      {
        title: 'Calculate',
        body: 'Energy cost, Scope 1 and 2 emissions, and emissions per tonne for each product and CN code — with the factor versions used.',
      },
      {
        title: 'Share',
        body: 'CBAM data packs, BRSR supplier sheets and energy reports, backed by a tamper-evident audit trail your verifier can check.',
      },
    ],
  },

  features: {
    label: 'Product',
    title: 'Everything you need to answer your buyers, in one place',
    items: [
      { title: 'Bills and invoices, read for you', body: 'Upload from a phone camera or computer. Extracted values show a confidence score and sit beside the original document.' },
      { title: 'Tally and meter imports', body: 'Bring in Tally XML or Excel exports and CSVs from meters or energy systems you already use, with a downloadable template.' },
      { title: 'Emissions per tonne by CN code', body: 'Scope 1 and 2 allocated to products by production weight per process, with data-quality flags and full lineage.' },
      { title: 'Energy insights that explain themselves', body: 'Power factor penalties, contract demand vs. peak, and tariff or fuel price changes — each with the numbers behind it.' },
      { title: 'Reports buyers ask for', body: 'CBAM data pack (Excel + PDF), monitoring plan draft, BRSR supplier sheet, monthly energy report and a verification pack.' },
      { title: 'Tamper-evident audit trail', body: 'Every upload, approval, edit and calculation is chained with SHA-256 hashes. Originals are never overwritten.' },
      { title: 'Access for your verifier', body: 'Invite a verifier or energy auditor with read-only access to one site and period, for a limited time.' },
      { title: 'Hindi and English', body: 'Switch language at any time. CBAM, GST, BRSR and CN code stay in English.' },
    ],
  },

  who: {
    label: "Who it's for",
    title: 'Built for units that sell to demanding buyers',
    segments: [
      {
        title: 'Steel and engineering units',
        examples: 'Fasteners, wire, castings, metal furniture',
        pains: [
          'EU buyers ask for emissions per tonne by CN code.',
          'Default values make your goods look worse than they are.',
          'Bills, Tally and production registers live in different places.',
        ],
      },
      {
        title: 'Leather units and tanneries',
        examples: 'Tanning, finishing, leather goods',
        pains: [
          'Coal, diesel and power costs keep rising with no clear view of why.',
          'Brands and export customers ask for energy and carbon data.',
          'Consent, ETP and lab records are hard to keep in one place.',
        ],
      },
      {
        title: 'Suppliers to large listed companies',
        examples: 'Component and material suppliers',
        pains: [
          'Customers send BRSR value-chain questionnaires every year.',
          'Their assurance providers want evidence behind every number.',
          'Nobody in the team has time to build spreadsheets from scratch.',
        ],
      },
    ],
  },

  whyNow: {
    label: 'Why now',
    title: 'The deadlines are already set',
    source: 'Source',
  },

  not: {
    label: 'What Carbonseed is not',
    title: 'Clear about what we do — and what we don’t',
    items: [
      { title: 'Not a verifier', body: 'We prepare clean, traceable data for your accredited verifier. We don’t replace them.' },
      { title: 'Not a carbon credit platform', body: 'We don’t issue, sell or trade carbon credits.' },
      { title: 'Not an SPCB tool', body: 'We don’t file SPCB submissions or monitor emissions. Compliance records are for your own record keeping.' },
      { title: 'Not predictive maintenance', body: 'We look at energy and carbon data, not machine health.' },
      { title: 'Not hardware', body: 'No sensors, meters or IoT devices — just the documents you already have.' },
    ],
  },

  pricing: {
    label: 'Pricing',
    title: 'Start with a pilot',
    free: 'Free pilot',
    duration: 'Duration',
    cta: 'Book a pilot',
    note: 'Prices in INR, excluding GST.',
    howTitle: 'How the pilot works',
    howSteps: [
      { title: 'Share your documents', body: 'Send last year’s electricity bills, fuel invoices and a Tally export — or upload them yourself.' },
      { title: 'We set up and review', body: 'Our team sets up your sites and products, and checks every extracted value against the documents.' },
      { title: 'You get your numbers', body: 'Emissions per tonne by CN code, energy insights and reports you can share with buyers and your verifier.' },
    ],
  },

  faq: {
    label: 'FAQ',
    title: 'Questions we hear often',
    items: [
      {
        q: 'Is my data safe?',
        a: 'Documents are stored in private storage and opened only through Carbonseed with short-lived links. Each company’s data is kept separate, every change is recorded in the audit trail, and you decide who can see what.',
      },
      {
        q: 'Do I need new meters?',
        a: 'No. Carbonseed works with what you already have: electricity bills, fuel invoices, Tally exports and CSV exports from existing meters or energy systems.',
      },
      {
        q: 'Does this replace my verifier?',
        a: 'No. Verification and assurance must be done by an accredited verifier or assurance provider. Carbonseed prepares traceable data and a verification pack that makes their work faster.',
      },
      {
        q: 'Which Tally versions work?',
        a: 'Tally Prime and Tally.ERP 9. Upload an XML export of your Day Book or vouchers, or an Excel export.',
      },
      {
        q: 'Is it available in Hindi?',
        a: 'Yes. Switch between English and Hindi at any time using the toggle at the top. Terms like CBAM, GST, BRSR and CN code stay in English.',
      },
      {
        q: 'How long is the pilot?',
        a: 'Three months. Early customers get a done-for-you service: you upload, and the Carbonseed team reviews everything in our admin panel.',
      },
    ],
  },

  ctaBand: {
    title: 'Ready to see your own numbers?',
    body: 'Book a pilot. Send us last year’s bills and we’ll take it from there.',
  },

  footer: {
    tagline: 'Energy and carbon data for Indian MSMEs.',
    made: 'Made in Lucknow, Uttar Pradesh',
    privacy: 'Privacy',
    terms: 'Terms',
    draft: 'Draft',
    contact: 'Contact',
    rights: '© 2026 Carbonseed',
  },

  pilot: {
    title: 'Book a pilot',
    sub: 'Tell us a little about your unit. We’ll call or WhatsApp you within two working days.',
    name: 'Your name',
    company: 'Company name',
    city: 'City',
    sector: 'Sector',
    phone: 'Phone',
    email: 'Email',
    whatsapp: 'You can contact me on WhatsApp',
    need: 'What do you need help with?',
    message: 'Anything else? (optional)',
    submit: 'Book my pilot',
    submitting: 'Sending…',
    thanksTitle: 'Thank you — we’ve got your request',
    thanksBody: 'Someone from the Carbonseed team will contact you within two working days.',
    backHome: 'Back to home',
    error: 'We couldn’t save your request right now. Please try again, or email us at',
    selectPlaceholder: 'Select…',
  },

  needs: { energy: 'Energy cost', cbam: 'CBAM', brsr: 'BRSR', other: 'Other' },

  sectors: {
    steel_engineering: 'Steel / engineering',
    fasteners: 'Fasteners',
    wire: 'Wire',
    castings: 'Castings',
    metal_furniture: 'Metal furniture',
    leather_tannery: 'Leather / tannery',
    supplier_listed: 'Supplier to a listed company',
    other: 'Other',
  },

  auth: {
    loginTitle: 'Log in to Carbonseed',
    loginSub: 'Welcome back.',
    email: 'Email',
    password: 'Password',
    login: 'Log in',
    loggingIn: 'Logging in…',
    noAccount: 'New to Carbonseed?',
    signupLink: 'Create an account',
    forgot: 'Forgot your password? Ask your Carbonseed contact for a reset link.',
    signupTitle: 'Create your company account',
    signupSub: 'We review every new company before it goes live — usually within a working day.',
    name: 'Your name',
    companyName: 'Company name',
    city: 'City',
    sector: 'Sector',
    phoneOptional: 'Phone (optional)',
    passwordHint: 'At least 10 characters.',
    createAccount: 'Create account',
    creating: 'Creating…',
    haveAccount: 'Already have an account?',
    loginLink: 'Log in',
    logout: 'Log out',
    inviteTitle: 'You’re invited',
    inviteBody: (company: string, role: string) => `You’ve been invited to ${company} as ${role}.`,
    inviteGuestScope: 'Read-only access to one site and period.',
    inviteAccept: 'Accept invite',
    inviteSignedInAs: (email: string) => `Signed in as ${email}.`,
    inviteInvalid: 'This invite link is invalid, used or expired. Ask for a new one.',
    resetTitle: 'Set a new password',
    resetFor: (email: string) => `For ${email}`,
    newPassword: 'New password',
    savePassword: 'Save password',
    resetDone: 'Password updated. You can log in now.',
    resetInvalid: 'This reset link is invalid, used or expired.',
  },

  errors: {
    generic: 'Something went wrong. Please try again.',
    network: 'Could not reach the server. Check your connection.',
    rate_limited: 'Too many attempts. Please wait a minute and try again.',
    invalid_credentials: 'Email or password is incorrect.',
    email_taken: 'An account with this email already exists. Please log in.',
    database_not_configured: 'The service is being set up. Please try again later.',
    required: 'Required',
    invalid_email: 'Enter a valid email',
    invalid_phone: 'Enter a valid 10-digit mobile number',
    password_too_short: 'At least 10 characters',
    password_too_long: 'Too long',
    too_short: 'Too short',
    pick_one: 'Pick at least one',
    reason_required: 'Please give a reason (at least 3 characters)',
    invalid_cn: 'CN code must be 4–8 digits',
    period_order: 'End date must be after start date',
    notFoundTitle: 'Page not found',
    notFoundBody: 'The page you’re looking for doesn’t exist.',
    forbidden: 'You don’t have permission to do this.',
  },

  roles: {
    owner: 'Owner',
    compliance_officer: 'Compliance officer',
    operator: 'Operator',
    viewer: 'Viewer',
    verifier: 'Verifier',
    energy_auditor: 'Energy auditor',
    super_admin: 'Super admin',
    staff: 'Staff',
  },

  companyStatus: {
    pending: 'Pending approval',
    lead: 'Lead',
    pilot: 'Pilot',
    active: 'Active',
    paused: 'Paused',
    rejected: 'Rejected',
  },

  appNav: {
    overview: 'Overview',
    upload: 'Upload',
    review: 'Review',
    activity: 'Activity data',
    emissions: 'Emissions',
    insights: 'Energy insights',
    reports: 'Reports',
    compliance: 'Compliance records',
    evidence: 'Evidence library',
    audit: 'Audit log',
    team: 'Team',
    settings: 'Settings',
    groupData: 'Data',
    groupResults: 'Results',
    groupRecords: 'Records',
    groupCompany: 'Company',
    switchCompany: 'Company',
    admin: 'Admin panel',
  },

  shell: {
    viewAsBanner: (company: string) => `Viewing ${company} as Carbonseed staff — read-only. Every view is recorded in the company audit log.`,
    exitViewAs: 'Back to admin',
    guestBanner: (until: string) => `Guest access (read-only) until ${until}.`,
    pendingTitle: 'Your company is waiting for approval',
    pendingBody: 'The Carbonseed team reviews every new company, usually within a working day. You can upload documents as soon as it is approved.',
    noCompanyTitle: 'You are not part of a company yet',
    noCompanyBody: 'Ask your company owner for an invite link, or create a company account.',
    demoBadge: 'Demo data',
    signedInAs: 'Signed in as',
  },

  adminNav: {
    title: 'Admin',
    overview: 'Overview',
    leads: 'Leads',
    companies: 'Companies',
    reviews: 'Review queue',
    factors: 'Emission factors',
    templates: 'Templates',
    jobs: 'Jobs',
    audit: 'Audit log',
    users: 'Users',
  },

  common: {
    loading: 'Loading…',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    create: 'Create',
    edit: 'Edit',
    delete: 'Delete',
    remove: 'Remove',
    back: 'Back',
    next: 'Next',
    view: 'View',
    open: 'Open',
    download: 'Download',
    copy: 'Copy',
    copied: 'Copied',
    search: 'Search',
    all: 'All',
    none: 'None',
    yes: 'Yes',
    no: 'No',
    status: 'Status',
    actions: 'Actions',
    date: 'Date',
    period: 'Period',
    from: 'From',
    to: 'To',
    site: 'Site',
    allSites: 'All sites',
    notes: 'Notes',
    retry: 'Retry',
    refresh: 'Refresh',
    close: 'Close',
    optional: 'optional',
    empty: 'Nothing here yet.',
    demo: 'Demo',
    draft: 'Draft',
    readOnly: 'Read-only',
    unknown: 'Unknown',
  },
};

type Widen<T> = T extends string
  ? string
  : T extends (...args: infer A) => string
    ? (...args: A) => string
    : T extends readonly (infer U)[]
      ? readonly Widen<U>[]
      : { [K in keyof T]: Widen<T[K]> };

export type Dict = Widen<typeof en>;
