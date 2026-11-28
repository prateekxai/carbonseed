import type { Lang } from '../config/site';

export interface LegalDoc {
  title: string;
  draftNote: string;
  updated: string;
  sections: { h: string; p?: string; list?: string[] }[];
}

/** Draft legal text. Not reviewed by a lawyer — marked "Draft" everywhere it appears. */
export const PRIVACY: Record<Lang, LegalDoc> = {
  en: {
    title: 'Privacy policy',
    draftNote: 'Draft — this policy has not yet been reviewed by a lawyer and may change before launch.',
    updated: 'Last updated: November 2026',
    sections: [
      { h: 'Who we are', p: 'Carbonseed is an energy and carbon data service for Indian MSMEs, based in Lucknow, Uttar Pradesh.' },
      {
        h: 'What we collect',
        list: [
          'Account details: name, email, phone, company name, city and sector.',
          'Documents you upload: electricity bills, fuel invoices, Tally exports, meter CSVs, evidence and compliance records.',
          'Data derived from those documents, your approvals and edits, and calculation results.',
          'Technical logs: IP address and browser details, used for security and rate limiting.',
        ],
      },
      {
        h: 'How we use it',
        list: [
          'To extract, review and calculate your energy and emissions data, and to generate the reports you request.',
          'To keep a tamper-evident audit trail of changes.',
          'To contact you about your pilot or account (including WhatsApp, only if you opt in).',
        ],
      },
      {
        h: 'Who can see your data',
        p: 'People you add to your company, guests you invite (read-only, limited to one site, period and time), and the Carbonseed team when reviewing data for you. Every staff "view as company" access is recorded in your audit log. We do not sell your data.',
      },
      { h: 'Storage and security', p: 'Documents are kept in private storage and opened only through Carbonseed using short-lived links. Passwords are stored as salted, peppered hashes.' },
      { h: 'Retention', p: 'We keep your data while your account is active and for as long as needed for your reporting obligations. Audit logs are append-only by design. Ask us to close your account at any time.' },
      { h: 'Your choices', p: 'You can ask for a copy of your data, or for corrections or deletion where the law allows, by emailing us.' },
      { h: 'Contact', p: 'Questions about privacy: write to the contact email shown in the footer.' },
    ],
  },
  hi: {
    title: 'प्राइवेसी पॉलिसी',
    draftNote: 'ड्राफ़्ट — इस पॉलिसी की अभी किसी वकील ने समीक्षा नहीं की है और लॉन्च से पहले इसमें बदलाव हो सकता है।',
    updated: 'आख़िरी बदलाव: नवंबर 2026',
    sections: [
      { h: 'हम कौन हैं', p: 'Carbonseed भारतीय MSME के लिए ऊर्जा और कार्बन डेटा सेवा है, जो लखनऊ, उत्तर प्रदेश से चलती है।' },
      {
        h: 'हम क्या जानकारी लेते हैं',
        list: [
          'अकाउंट की जानकारी: नाम, ईमेल, फ़ोन, कंपनी का नाम, शहर और सेक्टर।',
          'आपके अपलोड किए कागज़ात: बिजली बिल, ईंधन इनवॉइस, Tally एक्सपोर्ट, मीटर CSV, सबूत और कंप्लायंस रिकॉर्ड।',
          'इन कागज़ों से निकला डेटा, आपकी मंज़ूरियाँ और बदलाव, और गणना के नतीजे।',
          'तकनीकी लॉग: IP पता और ब्राउज़र की जानकारी, सुरक्षा और रेट-लिमिट के लिए।',
        ],
      },
      {
        h: 'हम इसका इस्तेमाल कैसे करते हैं',
        list: [
          'आपके ऊर्जा और उत्सर्जन डेटा को निकालने, जाँचने और गणना करने, और आपकी माँगी रिपोर्ट बनाने के लिए।',
          'बदलावों का ऐसा ऑडिट ट्रेल रखने के लिए जिससे छेड़छाड़ पकड़ में आ जाए।',
          'आपके पायलट या अकाउंट के बारे में संपर्क के लिए (WhatsApp सिर्फ़ आपकी सहमति से)।',
        ],
      },
      {
        h: 'आपका डेटा कौन देख सकता है',
        p: 'आपकी कंपनी में जोड़े गए लोग, आपके बुलाए मेहमान (सिर्फ़ देखने के लिए, एक साइट, अवधि और समय तक सीमित), और आपके लिए डेटा जाँचते समय Carbonseed टीम। स्टाफ़ का हर "कंपनी के रूप में देखें" एक्सेस आपके ऑडिट लॉग में दर्ज होता है। हम आपका डेटा नहीं बेचते।',
      },
      { h: 'स्टोरेज और सुरक्षा', p: 'कागज़ात प्राइवेट स्टोरेज में रखे जाते हैं और सिर्फ़ Carbonseed के ज़रिए कम समय वाले लिंक से खुलते हैं। पासवर्ड सॉल्ट और पेपर वाले हैश के रूप में रखे जाते हैं।' },
      { h: 'डेटा कब तक रखते हैं', p: 'जब तक आपका अकाउंट चालू है और आपकी रिपोर्टिंग ज़िम्मेदारियों के लिए जितना ज़रूरी हो। ऑडिट लॉग में सिर्फ़ जोड़ा जा सकता है, बदला नहीं जा सकता। आप कभी भी अकाउंट बंद करने को कह सकते हैं।' },
      { h: 'आपके विकल्प', p: 'हमें ईमेल करके आप अपने डेटा की कॉपी माँग सकते हैं, या जहाँ क़ानून अनुमति दे वहाँ सुधार या डिलीट करवा सकते हैं।' },
      { h: 'संपर्क', p: 'प्राइवेसी से जुड़े सवालों के लिए फ़ुटर में दिए ईमेल पर लिखें।' },
    ],
  },
};

export const TERMS: Record<Lang, LegalDoc> = {
  en: {
    title: 'Terms of service',
    draftNote: 'Draft — these terms have not yet been reviewed by a lawyer and may change before launch.',
    updated: 'Last updated: November 2026',
    sections: [
      { h: 'The service', p: 'Carbonseed helps you organise energy and carbon data from your own documents, calculate emissions, and prepare reports. It is software plus, during pilots, a review service by the Carbonseed team.' },
      {
        h: 'What the service is not',
        list: [
          'It is not verification or assurance, and does not replace an accredited verifier or assurance provider.',
          'It does not issue, sell or trade carbon credits.',
          'It does not file SPCB submissions or monitor emissions; compliance records are for your own record keeping.',
        ],
      },
      { h: 'Your responsibilities', p: 'You are responsible for the documents you upload and for approving the data used in calculations. Emission factors must come from the cited sources; check every report before you share it.' },
      { h: 'Accounts', p: 'Keep your password safe. Company owners decide who gets access, including time-limited guest access for verifiers and energy auditors.' },
      { h: 'Pilot', p: 'Pilots run for the period agreed with you. Pricing is shown on the website; the pilot may be free or paid as stated there.' },
      { h: 'Your data', p: 'You own your data. We process it only to provide the service, as described in the privacy policy.' },
      { h: 'Liability', p: 'The service is provided as is during the pilot. To the extent the law allows, Carbonseed is not liable for indirect losses arising from use of the service.' },
      { h: 'Governing law', p: 'These terms are governed by the laws of India, with courts in Lucknow, Uttar Pradesh having jurisdiction.' },
    ],
  },
  hi: {
    title: 'सेवा की शर्तें',
    draftNote: 'ड्राफ़्ट — इन शर्तों की अभी किसी वकील ने समीक्षा नहीं की है और लॉन्च से पहले इनमें बदलाव हो सकता है।',
    updated: 'आख़िरी बदलाव: नवंबर 2026',
    sections: [
      { h: 'सेवा', p: 'Carbonseed आपके अपने कागज़ों से ऊर्जा और कार्बन डेटा व्यवस्थित करने, उत्सर्जन की गणना करने और रिपोर्ट तैयार करने में मदद करता है। यह सॉफ़्टवेयर है, और पायलट के दौरान Carbonseed टीम की जाँच सेवा भी।' },
      {
        h: 'सेवा क्या नहीं है',
        list: [
          'यह वेरिफ़िकेशन या एश्योरेंस नहीं है, और मान्यता प्राप्त वेरिफ़ायर या एश्योरेंस प्रोवाइडर की जगह नहीं लेती।',
          'यह कार्बन क्रेडिट जारी नहीं करती, बेचती नहीं, न ही उनका व्यापार करती है।',
          'यह SPCB में कुछ जमा नहीं करती और न ही उत्सर्जन की निगरानी करती है; कंप्लायंस रिकॉर्ड आपके अपने रिकॉर्ड के लिए हैं।',
        ],
      },
      { h: 'आपकी ज़िम्मेदारियाँ', p: 'अपलोड किए कागज़ों और गणना में इस्तेमाल डेटा को मंज़ूरी देने की ज़िम्मेदारी आपकी है। एमिशन फ़ैक्टर बताए गए स्रोतों से ही होने चाहिए; हर रिपोर्ट साझा करने से पहले जाँच लें।' },
      { h: 'अकाउंट', p: 'अपना पासवर्ड सुरक्षित रखें। कंपनी के मालिक तय करते हैं कि किसे एक्सेस मिलेगा, जिसमें वेरिफ़ायर और एनर्जी ऑडिटर के लिए सीमित समय वाला मेहमान एक्सेस भी शामिल है।' },
      { h: 'पायलट', p: 'पायलट उतने समय चलता है जितना आपसे तय हुआ है। कीमत वेबसाइट पर दी गई है; पायलट वहाँ बताए अनुसार मुफ़्त या पेड हो सकता है।' },
      { h: 'आपका डेटा', p: 'डेटा आपका है। हम इसे सिर्फ़ सेवा देने के लिए, प्राइवेसी पॉलिसी में बताए तरीक़े से इस्तेमाल करते हैं।' },
      { h: 'ज़िम्मेदारी की सीमा', p: 'पायलट के दौरान सेवा जैसी है वैसी दी जाती है। क़ानून जहाँ तक अनुमति देता है, सेवा के इस्तेमाल से होने वाले अप्रत्यक्ष नुकसान के लिए Carbonseed ज़िम्मेदार नहीं है।' },
      { h: 'लागू क़ानून', p: 'ये शर्तें भारत के क़ानूनों के अधीन हैं, और लखनऊ, उत्तर प्रदेश की अदालतों का अधिकार क्षेत्र होगा।' },
    ],
  },
};
