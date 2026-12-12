// Manager → Branding copy, English and Arabic (Arabic as in Manager's own translations).
export type MLang = "en" | "ar";
const S = {
  title: ["Branding", "الهوية"],
  sub: ["How your storefront looks to customers. Applies to all {n} branches.", "كيف يبدو متجرك للزبائن. ينطبق على كل الفروع ({n})."],
  subOne: ["How your storefront looks to customers.", "كيف يبدو متجرك للزبائن."],
  freeNote: ["{names} not on Premium, so it shows your logo only. Premium branches show full branding.", "{names} ليس على Premium، لذا يظهر شعارك فقط. فروع Premium تعرض الهوية الكاملة."],
  unpublished: ["Unpublished changes", "تغييرات غير منشورة"],
  liveOn: ["Live on {n} branches", "منشور على {n} فروع"],
  liveOne: ["Live", "منشور"],
  discard: ["Discard", "تجاهل"],
  publishChanges: ["Publish changes", "نشر التغييرات"],
  publish: ["Publish", "نشر"],
  published: ["Published", "منشور"],
  publishing: ["Publishing…", "جارٍ النشر…"],
  toastPublished: ["Branding published to all {n} branches", "نُشرت الهوية على كل الفروع ({n})"],
  toastPublishedOne: ["Branding published", "نُشرت الهوية"],
  toastDiscarded: ["Changes discarded", "تم تجاهل التغييرات"],
  toastFailed: ["Couldn't save. Check your connection and try again.", "تعذّر الحفظ. تحقّق من الاتصال وحاول مجدداً."],
  s1: ["Brand, logo and cover", "العلامة والشعار والغلاف"],
  s2: ["Style", "النمط"],
  s3: ["Roundness and layout", "الزوايا والتخطيط"],
  s4: ["Store page", "صفحة المتجر"],
  brandName: ["Brand name", "اسم العلامة"],
  brandNameErr: ["Your brand needs a name.", "علامتك تحتاج إلى اسم."],
  businessType: ["Business type", "نوع النشاط"],
  brandNote: ["Applies to every branch. Renaming the brand doesn't change your store links.", "ينطبق على كل الفروع. تغيير اسم العلامة لا يغيّر روابط متجرك."],
  logo: ["Logo", "الشعار"],
  logoNote: ["Square PNG or JPG, at least 512 px.", "PNG أو JPG مربعة، 512 px على الأقل."],
  replace: ["Replace", "استبدال"],
  cover: ["Cover photo", "صورة الغلاف"],
  coverNote: ["Wide banner above your logo.", "شريط عريض فوق شعارك."],
  showCover: ["Show cover photo", "إظهار صورة الغلاف"],
  headerShows: ["Header shows", "يظهر في الأعلى"],
  headerNote: ["At the top of your store page.", "أعلى صفحة متجرك."],
  hLogo: ["Logo", "الشعار"], hName: ["Name", "الاسم"], hBoth: ["Both", "الاثنان"],
  coverOn: ["Cover photo on", "صورة الغلاف ظاهرة"], coverOff: ["No cover photo", "بلا صورة غلاف"],
  sumLogo: ["Logo only", "الشعار فقط"], sumName: ["Name only", "الاسم فقط"], sumBoth: ["Logo and name", "الشعار والاسم"],
  custom: ["Custom", "مخصص"],
  customNote: ["Your own colours and font.", "ألوانك وخطّك."],
  yourColours: ["Your colours", "ألوانك"],
  colourToEdit: ["Colour to edit", "اللون المراد تعديله"],
  bg: ["Background", "الخلفية"], ink: ["Text", "النص"], accent: ["Accent", "اللون المميّز"],
  fromLogo: ["From your logo", "من شعارك"],
  pickAny: ["Pick any colour", "اختر أي لون"],
  hex: ["Hex", "Hex"],
  font: ["Font", "الخط"],
  okText: ["Text readable", "النص مقروء"], badText: ["Text hard to read", "النص صعب القراءة"],
  okBtn: ["Buttons stand out", "الأزرار واضحة"], badBtn: ["Buttons blend in", "الأزرار غير واضحة"],
  hintText: ["Text is hard to read on this background. Pick a darker or lighter text color.", "النص صعب القراءة على هذه الخلفية. اختر لون نص أغمق أو أفتح."],
  hintBtn: ["Buttons blend into the background. Try a stronger accent.", "الأزرار تذوب في الخلفية. جرّب لوناً مميّزاً أقوى."],
  hintOk: ["Button text switches between white and black automatically.", "يتبدّل نص الأزرار بين الأبيض والأسود تلقائياً."],
  roundness: ["Roundness", "الزوايا"], roundNote: ["Buttons, photos and cards.", "الأزرار والصور والبطاقات."],
  sharp: ["Sharp", "حادة"], soft: ["Soft", "ناعمة"], round: ["Round", "دائرية"],
  menuLayout: ["Menu layout", "تصميم القائمة"],
  list: ["Photo list", "قائمة بالصور"], listSub: ["Small photo beside each item", "صورة صغيرة بجانب كل صنف"],
  grid: ["Photo grid", "شبكة صور"], gridSub: ["Big photos, two per row", "صور كبيرة، اثنتان في كل صف"],
  text: ["Text only", "نص فقط"], textSub: ["No photos needed", "لا حاجة للصور"],
  listNote: ["Items without a photo show as text, so you can add photos over time.", "تظهر الأصناف بلا صورة كنص، فيمكنك إضافة الصور تدريجياً."],
  gridNote: ["Best when every item has a good photo. Items without one show as text.", "الأفضل عندما يكون لكل صنف صورة جيدة. تظهر الأصناف بلا صورة كنص."],
  textNote: ["Names, descriptions and prices only. Photos you've added stay saved.", "الأسماء والأوصاف والأسعار فقط. تبقى صورك محفوظة."],
  announcement: ["Announcement", "إعلان"],
  annNote: ["One short line above your menu, in each of your store's languages.", "سطر قصير فوق قائمتك، بكل لغات متجرك."],
  annFree: ["One short line above your menu. Premium only.", "سطر قصير فوق قائمتك. للباقة المميزة فقط."],
  showAnn: ["Show announcement", "إظهار الإعلان"],
  main: ["{lang} (main)", "{lang} (الأساسية)"],
  annPh: ["e.g. Free delivery on orders over $25", "مثلاً: توصيل مجاني للطلبات فوق 25$"],
  annLangs: ["Your store's languages are set in Store profile → Region and languages. Empty ones show your main language.", "تُحدَّد لغات متجرك في ملف المتجر ← المنطقة واللغات. الحقول الفارغة تعرض لغتك الأساسية."],
  annOn: ["Announcement on", "الإعلان ظاهر"], annOff: ["No announcement", "بلا إعلان"],
  featured: ["Featured at the top", "المميّز في الأعلى"], featuredNote: ["The photo row above your menu.", "صف الصور فوق قائمتك."],
  popular: ["Most popular (automatic)", "الأكثر طلباً (تلقائياً)"],
  featuredSum: ["Featured: {x}", "مميّز: {x}"],
  preview: ["Preview", "معاينة"], draft: ["Draft", "مسودة"],
  fullPreview: ["Full-size preview", "معاينة بالحجم الكامل"], liveStore: ["Live store page", "صفحة المتجر الحالية"],
  backToEdit: ["Back to editing", "العودة للتعديل"],
  pvDirty: ["This is your real store page with your changes. Customers see them after you publish.", "هذه صفحة متجرك الحقيقية مع تغييراتك. يراها الزبائن بعد النشر."],
  pvClean: ["This is your real store page, as customers see it.", "هذه صفحة متجرك الحقيقية كما يراها الزبائن."],
  previewTitle: ["Store page preview", "معاينة صفحة المتجر"],
} as const;
export type MKey = keyof typeof S;
export const mt = (lang: MLang, k: MKey, v?: Record<string, string | number>) => {
  let s: string = S[k][lang === "ar" ? 1 : 0];
  if (v) for (const [a, b] of Object.entries(v)) s = s.replace("{" + a + "}", String(b));
  return s;
};

export const KINDS: [string, string, string][] = [
  ["restaurant", "Restaurant", "مطعم"], ["coffee", "Coffee shop", "مقهى"], ["bakery", "Bakery", "مخبز"], ["cloud", "Cloud kitchen", "مطبخ سحابي"],
  ["bar", "Bar", "بار"], ["dessert", "Dessert shop", "محل حلويات"], ["grocery", "Grocery market", "متجر بقالة"],
];
export const KIND_NOTE: Record<string, [string, string]> = {
  restaurant: ["Restaurant: photo row at the top, choices open before adding, Order again in the basket. Change Business type above for a coffee shop, bakery or dessert shop.", "مطعم: صف صور في الأعلى، تُفتح الخيارات قبل الإضافة، وزر «اطلب مجدداً» في السلة. غيّر نوع النشاط أعلاه لمقهى أو مخبز أو محل حلويات."],
  coffee: ["Coffee shop: Your usual at the top, + adds the usual size and milk, pickup first.", "مقهى: طلبك المعتاد في الأعلى، زر + يضيف الحجم والحليب المعتادين، والاستلام أولاً."],
  bakery: ["Bakery: works like a coffee shop: Your usual, quick add, pickup first.", "مخبز: يعمل مثل المقهى: طلبك المعتاد، إضافة سريعة، والاستلام أولاً."],
  dessert: ["Dessert shop: works like a coffee shop: Your usual, quick add, pickup first.", "محل حلويات: يعمل مثل المقهى: طلبك المعتاد، إضافة سريعة، والاستلام أولاً."],
  grocery: ["Grocery market: works like a restaurant: photo row at the top, + adds straight away, delivery first.", "متجر بقالة: يعمل مثل المطعم: صف صور في الأعلى، + يضيف مباشرة، والتوصيل أولاً."],
  cloud: ["Cloud kitchen: works like a restaurant, delivery first.", "مطبخ سحابي: يعمل مثل المطعم، والتوصيل أولاً."],
  bar: ["Bar: works like a restaurant: photo row at the top, choices open before adding.", "بار: يعمل مثل المطعم: صف صور في الأعلى، تُفتح الخيارات قبل الإضافة."],
};
/** Language codes → names, for the announcement fields. */
export const LANG_NAMES: Record<string, [string, string]> = {
  en: ["English", "الإنجليزية"], ar: ["Arabic", "العربية"], fr: ["French", "الفرنسية"], es: ["Spanish", "الإسبانية"], de: ["German", "الألمانية"],
  it: ["Italian", "الإيطالية"], tr: ["Turkish", "التركية"], pt: ["Portuguese", "البرتغالية"], ru: ["Russian", "الروسية"], hy: ["Armenian", "الأرمنية"],
};
export const RTL_LANGS = ["ar", "ur", "fa", "he"];
/** Arabic names for the fonts (same order as FONTS). */
export const FONT_AR = ["نظيف", "عصري", "ودود", "أنيق", "ناعم", "عريض", "كلاسيكي"];
