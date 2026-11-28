/**
 * Site configuration: contact details, pricing, and the "Why now" facts.
 * Edit this file to change what the public website shows — no other code changes needed.
 */
import { DEFAULT_CONTACT_EMAIL } from '@carbonseed/shared';

export const SITE = {
  name: 'Carbonseed',
  url: 'https://carbonseed.pages.dev',
  contactEmail: import.meta.env.VITE_CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL,
  ogImage: '/og.png',
};

export type Lang = 'en' | 'hi';
type L = Record<Lang, string>;

export interface Plan {
  id: string;
  name: L;
  /** true = free pilot; false = paid, shown with priceInr */
  isFree: boolean;
  priceInr: number | null;
  period: L;
  duration: L;
  features: L[];
}

/** One Pilot plan (spec §6). Flip `isFree` and set `priceInr` to switch to a paid pilot. */
export const PRICING: Plan[] = [
  {
    id: 'pilot',
    name: { en: 'Pilot', hi: 'पायलट' },
    isFree: true,
    priceInr: null,
    period: { en: 'per month', hi: 'प्रति माह' },
    duration: { en: '3 months', hi: '3 महीने' },
    features: [
      { en: 'Done-for-you: you upload, our team reviews', hi: 'हमारी टीम आपके लिए काम करती है: आप अपलोड करें, हम जाँच करें' },
      { en: 'Electricity bills, fuel invoices, Tally and meter CSV imports', hi: 'बिजली बिल, ईंधन इनवॉइस, Tally और मीटर CSV इम्पोर्ट' },
      { en: 'Scope 1 and 2 emissions and emissions per tonne by CN code', hi: 'Scope 1 और 2 उत्सर्जन, और CN code के अनुसार प्रति टन उत्सर्जन' },
      { en: 'CBAM data pack, BRSR supplier sheet, monthly energy report', hi: 'CBAM डेटा पैक, BRSR सप्लायर शीट, मासिक ऊर्जा रिपोर्ट' },
      { en: 'Verification pack with audit trail for your verifier', hi: 'आपके वेरिफ़ायर के लिए ऑडिट ट्रेल के साथ वेरिफ़िकेशन पैक' },
      { en: 'Up to 2 sites, unlimited team members', hi: '2 साइट तक, टीम के सदस्य असीमित' },
    ],
  },
];

export interface WhyNowFact {
  text: L;
  source: string;
  url: string;
}

/** Only these facts, each with its source link (spec §6). No other statistics on the site. */
export const WHY_NOW: WhyNowFact[] = [
  {
    text: {
      en: 'The CBAM definitive phase began on 1 January 2026.',
      hi: 'CBAM का निर्णायक (definitive) चरण 1 जनवरी 2026 से शुरू हो चुका है।',
    },
    source: 'Down To Earth',
    url: 'https://www.downtoearth.org.in/economy/eus-carbon-rules-enter-implementation-phase-putting-indian-msmes-under-pressure',
  },
  {
    text: {
      en: 'Without actual data, default values carry mark-ups of 10% in 2026, 20% in 2027 and 30% from 2028 onwards.',
      hi: 'असली डेटा न होने पर डिफ़ॉल्ट वैल्यू पर 2026 में 10%, 2027 में 20% और 2028 से 30% मार्क-अप लगता है।',
    },
    source: 'Kotak Neo',
    url: 'https://www.kotakneo.com/news/market-news/india-msme-compliance-costs-eu-carbon-border-adjustment-mechanism-2026/',
  },
  {
    text: {
      en: 'The first annual CBAM declaration is due on 30 September 2027.',
      hi: 'पहला वार्षिक CBAM डिक्लेरेशन 30 सितंबर 2027 तक जमा करना है।',
    },
    source: 'Business Today',
    url: 'https://www.businesstoday.in/amp/industry/story/eus-new-carbon-tax-could-hit-thousands-of-indian-msmes-can-they-adapt-536301-2026-06-11',
  },
  {
    text: {
      en: 'Extending CBAM to downstream goods such as screws, bolts, wire, tubes and metal furniture has been proposed from 2028.',
      hi: 'स्क्रू, बोल्ट, वायर, ट्यूब और मेटल फ़र्नीचर जैसे डाउनस्ट्रीम सामान पर 2028 से CBAM लागू करने का प्रस्ताव है।',
    },
    source: 'Mondaq',
    url: 'https://www.mondaq.com/climate-change/1858986/eus-cbam-downstream-extension-and-anti-circumvention-amendments-the-road-to-trilogue',
  },
  {
    text: {
      en: 'BRSR value-chain disclosures need third-party assessment or assurance from FY2026-27.',
      hi: 'FY2026-27 से BRSR वैल्यू-चेन डिस्क्लोज़र के लिए थर्ड-पार्टी असेसमेंट या एश्योरेंस ज़रूरी है।',
    },
    source: 'Mondaq',
    url: 'https://www.mondaq.com/india/diversity-equity-inclusion/1702688/esg-compliance-in-india-new-reporting-mandates',
  },
];
