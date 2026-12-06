export const VEG_TELUGU_NAMES: Record<string, string> = {
  'Tomato': 'టమోటా',
  'Onion': 'ఉల్లిపాయ',
  'Potato': 'బంగాళాదుంప',
  'Green Chilli': 'పచ్చిమిర్చి',
  'Brinjal': 'వంకాయ',
  'Okra': 'బెండకాయ',
  'Cabbage': 'క్యాబేజీ',
  'Cauliflower': 'కాలీఫ్లవర్',
  'Spinach': 'పాలకూర',
  'Bottle Gourd': 'సొరకాయ',
  'Capsicum': 'క్యాప్సికం',
  'Cucumber': 'దోసకాయ',
  'Peas': 'బఠానీలు',
  'Beans': 'బీన్స్',
  'Radish': 'ముల్లంగి',
  'Ginger': 'అల్లం',
};

export const VEG_HINDI_NAMES: Record<string, string> = {
  'Tomato': 'टमाटर',
  'Onion': 'प्याज',
  'Potato': 'आलू',
  'Green Chilli': 'हरी मिर्च',
  'Brinjal': 'बैंगन',
  'Okra': 'भिंडी',
  'Cabbage': 'पत्ता गोभी',
  'Cauliflower': 'फूलगोभी',
  'Spinach': 'पालक',
  'Bottle Gourd': 'लौकी',
  'Capsicum': 'शिमला मिर्च',
  'Cucumber': 'खीरा',
  'Peas': 'मटर',
  'Beans': 'फलियां',
  'Radish': 'मूली',
  'Ginger': 'अदरक',
};

export const VEG_EMOJIS: Record<string, string> = {
  'Tomato': '🍅',
  'Onion': '🧅',
  'Potato': '🥔',
  'Green Chilli': '🌶️',
  'Brinjal': '🍆',
  'Okra': '🫑',
  'Cabbage': '🥬',
  'Cauliflower': '🥦',
  'Spinach': '🌿',
  'Bottle Gourd': '🥒',
  'Capsicum': '🫑',
  'Cucumber': '🥒',
  'Peas': '🫛',
  'Beans': '🫘',
  'Radish': '🥕',
  'Ginger': '🫚',
};

export type AppLang = 'en-IN' | 'te-IN' | 'hi-IN';

export const getVegTelugu = (name: string): string => {
  if (!name) return '';
  const key = Object.keys(VEG_TELUGU_NAMES).find(k => name.toLowerCase().includes(k.toLowerCase()));
  return key ? VEG_TELUGU_NAMES[key] : '';
};

export const getVegHindi = (name: string): string => {
  if (!name) return '';
  const key = Object.keys(VEG_HINDI_NAMES).find(k => name.toLowerCase().includes(k.toLowerCase()));
  return key ? VEG_HINDI_NAMES[key] : '';
};

export const getVegLocalName = (name: string, lang: AppLang): string => {
  if (lang === 'te-IN') return getVegTelugu(name) || name;
  if (lang === 'hi-IN') return getVegHindi(name) || name;
  return name;
};

export const getVegEmoji = (name: string): string => {
  if (!name) return '🥬';
  const key = Object.keys(VEG_EMOJIS).find(k => name.toLowerCase().includes(k.toLowerCase()));
  return key ? VEG_EMOJIS[key] : '🥬';
};

export const speakText = (text: string, lang: AppLang = 'en-IN', onEnd?: () => void) => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
    onEnd?.();
    return;
  }
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onEnd?.();
  };
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.95;
    if (onEnd) {
      utterance.onend = finish;
      utterance.onerror = finish;
      setTimeout(finish, 6000);
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    finish();
  }
};

export const FARMER_COPY: Record<AppLang, {
  title: string;
  subtitle: string;
  listenGuide: string;
  activeCrops: string;
  pendingOrders: string;
  earnings: string;
  tabInventory: string;
  tabOrders: string;
  tabAdvisor: string;
  addCropTitle: string;
  pickVeg: string;
  pickDistrict: string;
  autoGps: string;
  gpsLocked: string;
  qtyLabel: string;
  payRateLabel: string;
  listButton: string;
  listenOrder: string;
  acceptPack: string;
  dispatchBtn: string;
  deliveredBtn: string;
}> = {
  'en-IN': {
    title: 'Farmer Dashboard',
    subtitle: 'Tap picture or speak to sell your crop',
    listenGuide: 'Listen',
    activeCrops: 'Active Crops',
    pendingOrders: 'To Pack',
    earnings: 'Earnings',
    tabInventory: 'My Crops',
    tabOrders: 'Orders',
    tabAdvisor: 'AI Predictor',
    addCropTitle: 'Sell Crop (Tap Picture or Speak)',
    pickVeg: '1. Tap Vegetable Picture',
    pickDistrict: 'District',
    autoGps: 'Locate Me',
    gpsLocked: 'GPS Locked',
    qtyLabel: '2. Tap or Enter Weight (kg)',
    payRateLabel: 'Equal Daily Pay',
    listButton: 'List Crop Now',
    listenOrder: 'Listen',
    acceptPack: 'Pack Order',
    dispatchBtn: 'Hand Over',
    deliveredBtn: 'Delivered',
  },
  'te-IN': {
    title: 'రైతు డ్యాష్‌బోర్డ్',
    subtitle: 'బొమ్మను తాకండి లేదా మాట్లాడి పంట అమ్మండి',
    listenGuide: 'వినండి',
    activeCrops: 'నా పంటలు',
    pendingOrders: 'ప్యాక్ చేయాలి',
    earnings: 'ఆదాయం',
    tabInventory: 'నా పంటలు',
    tabOrders: 'ఆర్డర్లు',
    tabAdvisor: 'ధర అంచనా (AI)',
    addCropTitle: 'పంట అమ్మండి (బొమ్మ తాకండి)',
    pickVeg: '1. కూరగాయ బొమ్మను ఎంచుకోండి',
    pickDistrict: 'జిల్లా',
    autoGps: 'నా ఊరు (GPS)',
    gpsLocked: 'స్థానం ఖరారు',
    qtyLabel: '2. బరువు ఎంచుకోండి (kg)',
    payRateLabel: 'సమాన రోజువారీ ధర',
    listButton: 'పంటను లిస్ట్ చేయండి',
    listenOrder: 'వినండి',
    acceptPack: 'ప్యాక్ చేయండి',
    dispatchBtn: 'డెలివరీకి ఇవ్వండి',
    deliveredBtn: 'డెలివరీ అయింది',
  },
  'hi-IN': {
    title: 'किसान डैशबोर्ड',
    subtitle: 'फसल बेचने के लिए तस्वीर दबाएं या बोलें',
    listenGuide: 'सुनें',
    activeCrops: 'मेरी फसलें',
    pendingOrders: 'पैक करें',
    earnings: 'कमाई',
    tabInventory: 'मेरी फसलें',
    tabOrders: 'ऑर्डर',
    tabAdvisor: 'दाम अनुमान (AI)',
    addCropTitle: 'फसल बेचें (तस्वीर दबाएं)',
    pickVeg: '1. सब्जी की तस्वीर चुनें',
    pickDistrict: 'जिला',
    autoGps: 'मेरा स्थान (GPS)',
    gpsLocked: 'लोकेशन लॉक',
    qtyLabel: '2. वजन चुनें (kg)',
    payRateLabel: 'समान दैनिक दाम',
    listButton: 'फसल लिस्ट करें',
    listenOrder: 'सुनें',
    acceptPack: 'पैक करें',
    dispatchBtn: 'सवारी को दें',
    deliveredBtn: 'डिलीवर हुआ',
  },
};
