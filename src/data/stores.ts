// Two demo stores, one per preset. Block Party matches the App, Manager and Super demo (Hamra branch, USD).
import { USD, type AddonGroup, type Area, type Hours, type Product, type Store, type T } from "./types";

const t = (en: string, ar: string): T => ({ en, ar });
const img = (n: string) => `/img/${n}.webp`;
const week = (from: string, to: string, late?: string): Hours[] => Array.from({ length: 7 }, (_, i) => ({ open: true, from, to: late && i >= 4 ? late : to }));
const P = (id: string, name: T, price: number, cats: string[], x: Partial<Product> = {}): Product => ({ id, name, price, cats, labels: [], addons: [], stock: null, ...x });
// Straight-line distance in km between two points.
export const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return +(12742 * Math.asin(Math.sqrt(h))).toFixed(1);
};
// Neighbourhoods with their centre (OpenStreetMap). The real build ships the full Lebanon list; the store's rings decide who's in.
export const AREAS: [string, string, string, number, number][] = [
  ["hamra", "Hamra", "الحمرا", 33.8960, 35.4810], ["rasbeirut", "Ras Beirut", "رأس بيروت", 33.9010, 35.4780], ["clemenceau", "Clemenceau", "كليمنصو", 33.8988, 35.4878],
  ["ainmreisseh", "Ain el Mreisseh", "عين المريسة", 33.9010, 35.4905], ["sanayeh", "Sanayeh", "الصنائع", 33.8942, 35.4885], ["manara", "Manara", "المنارة", 33.8995, 35.4700],
  ["verdun", "Verdun", "فردان", 33.8875, 35.4830], ["koraytem", "Koraytem", "قريطم", 33.8925, 35.4775], ["zarif", "Zarif", "زريف", 33.8890, 35.4935],
  ["raouche", "Raouche", "الروشة", 33.8890, 35.4715], ["marelias", "Mar Elias", "مار الياس", 33.8800, 35.4890], ["downtown", "Downtown", "وسط البلد", 33.8965, 35.5020],
  ["tallet", "Tallet el Khayyat", "تلة الخياط", 33.8845, 35.4800], ["achrafieh", "Achrafieh", "الأشرفية", 33.8870, 35.5230], ["gemmayzeh", "Gemmayzeh", "الجميزة", 33.8955, 35.5160],
  ["marmikhael", "Mar Mikhael", "مار مخايل", 33.8975, 35.5225], ["badaro", "Badaro", "بدارو", 33.8730, 35.5165], ["jnah", "Jnah", "الجناح", 33.8620, 35.4815],
  ["furnchebbak", "Furn el Chebbak", "فرن الشباك", 33.8690, 35.5260], ["birhassan", "Bir Hassan", "بئر حسن", 33.8660, 35.4860], ["sinelfil", "Sin el Fil", "سن الفيل", 33.8780, 35.5380],
  ["hazmieh", "Hazmieh", "الحازمية", 33.8560, 35.5410], ["dekwaneh", "Dekwaneh", "الدكوانة", 33.8800, 35.5480], ["dbayeh", "Dbayeh", "ضبية", 33.9470, 35.5880],
  ["zouk", "Zouk Mosbeh", "زوق مصبح", 33.9560, 35.6020], ["kaslik", "Kaslik", "الكسليك", 33.9730, 35.6090], ["jounieh", "Jounieh", "جونيه", 33.9808, 35.6178],
  ["adma", "Adma", "أدما", 33.9930, 35.6280], ["ghazir", "Ghazir", "غزير", 34.0180, 35.6560],
];
const CITY_OF: Record<string, string> = {
  jnah: "baabda", birhassan: "baabda", furnchebbak: "baabda", hazmieh: "baabda",
  sinelfil: "metn", dekwaneh: "metn", dbayeh: "metn",
  zouk: "keserwan", kaslik: "keserwan", jounieh: "keserwan", adma: "keserwan", ghazir: "keserwan",
};
const areasFrom = (pin: { lat: number; lng: number }): Area[] =>
  AREAS.map(([id, en, ar, lat, lng]) => ({ id, name: t(en, ar), lat, lng, city: CITY_OF[id] || "beirut", km: kmBetween(pin, { lat, lng }) })).sort((x, y) => x.km - y.km);

// ---- Block Party · Hamra (restaurant) -------------------------------------------------------------------------
const bpAddons: AddonGroup[] = [
  { id: "size", name: t("Choose your size", "اختر الحجم"), type: "one", required: true, options: [
    { id: "m", name: t("Medium · 30 cm", "وسط · 30 سم"), price: 0, inStock: true, default: true }, { id: "l", name: t("Large · 36 cm", "كبير · 36 سم"), price: 3, inStock: true }] },
  { id: "crust", name: t("Crust", "العجينة"), type: "one", required: true, options: [
    { id: "classic", name: t("Classic", "كلاسيك"), price: 0, inStock: true }, { id: "cheese", name: t("Cheese-stuffed crust", "أطراف محشوة بالجبنة"), price: 3, inStock: true }, { id: "thin", name: t("Thin & crispy", "رقيقة ومقرمشة"), price: 0, inStock: true }] },
  { id: "extras", name: t("Make it yours", "على ذوقك"), type: "several", required: false, max: 4, options: [
    { id: "xcheese", name: t("Extra mozzarella", "موزاريلا إضافية"), price: 1.5, inStock: true }, { id: "jal", name: t("Jalapeños", "هالابينو"), price: 1, inStock: true },
    { id: "olives", name: t("Black olives", "زيتون أسود"), price: 1, inStock: false }, { id: "mush", name: t("Mushrooms", "فطر"), price: 1, inStock: true }, { id: "sujuk", name: t("Sujuk", "سجق"), price: 2, inStock: true }] },
  { id: "remove", name: t("Remove", "إزالة"), type: "remove", required: false, options: [
    { id: "noonion", name: t("No onion", "بلا بصل"), price: 0, inStock: true }, { id: "nopep", name: t("No peppers", "بلا فلفل"), price: 0, inStock: true }] },
  { id: "dip", name: t("Add a dip", "أضف صلصة"), type: "several", required: false, max: 3, options: [
    { id: "ranch", name: t("Ranch", "رانش"), price: 0.75, inStock: true }, { id: "garlic", name: t("Garlic", "ثوم"), price: 0.75, inStock: true }, { id: "hot", name: t("Hot honey", "عسل حار"), price: 1, inStock: true }] },
];
const pizza = ["size", "crust", "extras", "remove", "dip"];
export const blockParty: Store = {
  slug: "blockparty", brandName: t("Block Party", "بلوك بارتي"), businessType: "restaurant", logo: img("logo-blockparty"), cover: img("pepperoni-party"),
  branding: { theme: "pop", logoCols: ["#C2300B", "#1E3F9E", "#F2B705"], custom: { bg: "#FFF7F3", ink: "#2B1410", accent: "#C2300B" }, layout: "list", font: 0, corners: "soft", cover: true, header: "both" },
  announcement: t("Free delivery on orders over $25", "توصيل مجاني للطلبات فوق 25$"),
  branch: {
    id: "hamra", name: t("Hamra", "الحمرا"), link: "dinelabs.co/blockparty", address: t("Hamra Street, Beirut", "شارع الحمرا، بيروت"), lat: 33.8966, lng: 35.4823, phone: "+961 1 345 678", whatsapp: "+961 71 214 870",
    instagram: "@blockpartypizza", tiktok: "@blockparty.lb", country: "Lebanon", currency: USD, languages: ["en", "ar", "fr"],
    hours: week("11:00", "22:00", "23:30"), special: [{ date: "22 Nov", label: t("Independence Day", "عيد الاستقلال"), closed: true }], status: { kind: "open" },
    pickup: { on: true, readyMin: 20 },
    delivery: { on: true, zones: [{ id: "z1", km: 2, fee: 1, min: 10, time: [25, 35] }, { id: "z2", km: 4, fee: 2, min: 15, time: [35, 45] }, { id: "z3", km: 6, fee: 3.5, min: 20, time: [45, 60] }], areas: areasFrom({ lat: 33.8966, lng: 35.4823 }) },
    dinein: { on: true, tables: 12 }, tips: { on: true, pcts: [10, 15, 20] }, plan: "premium",
  },
  categories: [
    { id: "pizzas", name: t("Pizzas", "بيتزا"), featured: true }, { id: "sides", name: t("Sides & dips", "مقبلات وصلصات") },
    { id: "sweets", name: t("Crêpes & sweets", "كريب وحلويات") }, { id: "drinks", name: t("Drinks", "مشروبات") },
  ],
  products: [
    P("pepperoni", t("Pepperoni Party", "بيبروني بارتي"), 10, ["pizzas"], { photo: img("pepperoni-party"), desc: t("Double pepperoni, mozzarella and our slow-cooked tomato sauce.", "بيبروني مضاعف، موزاريلا وصلصة طماطم مطهوة على مهل."), labels: ["Meat"], addons: pizza, popular: true }),
    P("philly", t("Philly Steak", "فيلي ستيك"), 12, ["pizzas"], { photo: img("philly-steak"), desc: t("Shaved beef, peppers, onion and provolone.", "شرائح لحم بقري، فلفل، بصل وجبنة بروفولون."), labels: ["Meat"], addons: pizza, popular: true }),
    P("tomcheese", t("Tomato & Cheese", "طماطم وجبنة"), 9, ["pizzas"], { photo: img("tomato-cheese"), desc: t("San Marzano tomato, fresh mozzarella, basil.", "طماطم سان مارزانو، موزاريلا طازجة، ريحان."), labels: ["Vegetarian"], addons: pizza }),
    P("bbq", t("BBQ Chicken", "دجاج باربكيو"), 12, ["pizzas"], { photo: img("bbq-chicken"), desc: t("Smoky BBQ chicken, red onion, mozzarella, ranch drizzle.", "دجاج باربكيو مدخّن، بصل أحمر، موزاريلا وصلصة رانش."), labels: ["Meat"], addons: pizza, popular: true }),
    P("diavola", t("Spicy Diavola", "ديافولا حارة"), 12.5, ["pizzas"], { photo: img("diavola"), desc: t("Spicy salami, chilli flakes, fior di latte.", "سلامي حارة، رقائق فلفل، جبنة فيور دي لاتيه."), labels: ["Spicy", "Meat", "New"], addons: pizza }),
    P("burrata", t("Burrata & Pomodoro", "بوراتا وبومودورو"), 14, ["pizzas"], { photo: img("burrata"), desc: t("Whole burrata on tomato, basil and olive oil.", "بوراتا كاملة على الطماطم مع ريحان وزيت زيتون."), labels: ["Vegetarian", "Chef's pick"], addons: pizza }),
    P("margherita", t("Margherita", "مارغريتا"), 9, ["pizzas"], { photo: img("margherita"), desc: t("Tomato, mozzarella, basil, olive oil.", "طماطم، موزاريلا، ريحان، زيت زيتون."), labels: ["Vegetarian"], addons: pizza, stock: { until: "today" } }),
    P("fourcheese", t("Four Cheese Melt", "أربعة أجبان"), 12, ["pizzas"], { desc: t("Mozzarella, cheddar, gorgonzola, parmesan.", "موزاريلا، شيدر، غورغونزولا، بارميزان."), labels: ["Vegetarian"], addons: pizza }),
    P("knots", t("Garlic Knots", "عقد الثوم"), 5, ["sides"], { desc: t("Six knots, garlic butter, parmesan.", "ست عقد بزبدة الثوم والبارميزان."), labels: ["Vegetarian"], addons: ["dip"] }),
    P("fries", t("Seasoned Fries", "بطاطا متبّلة"), 4, ["sides"], { desc: t("Crispy fries with our house seasoning.", "بطاطا مقرمشة مع بهاراتنا الخاصة."), labels: ["Vegan"], addons: ["dip"] }),
    P("hazelnut", t("Chocolate Hazelnut Crêpe", "كريب شوكولا وبندق"), 7, ["sweets"], { photo: img("hazelnut-crepe"), desc: t("Hazelnut chocolate and toasted hazelnuts.", "شوكولا بالبندق وبندق محمّص."), labels: ["Vegetarian"], popular: true }),
    P("strawberry", t("Strawberry Dream Crêpe", "كريب الفراولة"), 7.5, ["sweets"], { photo: img("strawberry-crepe"), desc: t("Fresh strawberries, cream and white chocolate.", "فراولة طازجة، كريمة وشوكولا بيضاء."), labels: ["Vegetarian"] }),
    P("pistachio", t("Pistachio Crêpe", "كريب الفستق"), 9, ["sweets"], { photo: img("pistachio-crepe"), desc: t("Crêpe ribbons, pistachio cream, vanilla ice cream.", "شرائح كريب، كريمة الفستق وبوظة الفانيليا."), labels: ["Vegetarian", "New"] }),
    P("lemonade", t("Fresh Lemonade", "ليموناضة طازجة"), 3, ["drinks"], { desc: t("Squeezed to order, with mint.", "تُعصر عند الطلب، مع النعناع."), labels: ["Vegan"] }),
    P("soda", t("Soft Drink · 330 ml", "مشروب غازي · 330 مل"), 2.5, ["drinks"], { labels: [] }),
    P("water", t("Still Water · 500 ml", "مياه · 500 مل"), 1.5, ["drinks"], { labels: [] }),
  ],
  addonGroups: bpAddons,
  promotions: [
    { id: "fd25", kind: "free_delivery", value: 0, minOrder: 25, label: t("Free delivery over $25", "توصيل مجاني فوق 25$") },
    { id: "block10", kind: "code", code: "BLOCK10", value: 10, pct: true, minOrder: 15, label: t("10% off", "خصم 10%") },
  ],
};

// ---- Juniper Coffee · Badaro (coffee shop) ---------------------------------------------------------------------
const coffeeAddons: AddonGroup[] = [
  { id: "size", name: t("Size", "الحجم"), type: "one", required: true, options: [
    { id: "s", name: t("Small · 8 oz", "صغير · 8 أونصة"), price: 0, inStock: true, default: true }, { id: "m", name: t("Medium · 12 oz", "وسط · 12 أونصة"), price: 0.5, inStock: true }, { id: "l", name: t("Large · 16 oz", "كبير · 16 أونصة"), price: 1, inStock: true }] },
  { id: "milk", name: t("Milk", "الحليب"), type: "one", required: true, options: [
    { id: "full", name: t("Full-fat", "كامل الدسم"), price: 0, inStock: true, default: true }, { id: "skim", name: t("Skimmed", "خالي الدسم"), price: 0, inStock: true },
    { id: "oat", name: t("Oat", "شوفان"), price: 0.75, inStock: true }, { id: "almond", name: t("Almond", "لوز"), price: 0.75, inStock: false }] },
  { id: "shots", name: t("Extras", "إضافات"), type: "several", required: false, max: 3, options: [
    { id: "shot", name: t("Extra shot", "شوت إضافي"), price: 0.75, inStock: true }, { id: "vanilla", name: t("Vanilla syrup", "شراب الفانيليا"), price: 0.5, inStock: true }, { id: "caramel", name: t("Caramel syrup", "شراب الكراميل"), price: 0.5, inStock: true }] },
  { id: "sugar", name: t("Sweetness", "السكر"), type: "one", required: false, options: [
    { id: "none", name: t("No sugar", "بلا سكر"), price: 0, inStock: true }, { id: "less", name: t("Less sweet", "سكر خفيف"), price: 0, inStock: true }, { id: "reg", name: t("Regular", "عادي"), price: 0, inStock: true }] },
];
const milkDrink = ["size", "milk", "shots", "sugar"];
// Block Party's other branches (same menu; own address, hours, status and delivery rings), matching Manager's demo.
const bpHamra = blockParty.branch;
blockParty.branches = [
  bpHamra,
  { ...bpHamra, id: "achrafieh", name: t("Achrafieh", "الأشرفية"), link: "dinelabs.co/blockparty/achrafieh", address: t("Sassine Square, Achrafieh", "ساحة ساسين، الأشرفية"), lat: 33.8868, lng: 35.5236,
    phone: "+961 1 205 410", whatsapp: "+961 71 205 410", status: { kind: "paused", types: "all", until: "19:30" }, 
    delivery: { ...bpHamra.delivery, areas: areasFrom({ lat: 33.8868, lng: 35.5236 }) } },
  { ...bpHamra, id: "jounieh", name: t("Jounieh", "جونيه"), link: "dinelabs.co/blockparty/jounieh", address: t("Old Souk, Jounieh", "السوق القديم، جونيه"), lat: 33.9808, lng: 35.6178,
    phone: "+961 9 640 210", whatsapp: "+961 76 640 210", hours: week("12:00", "23:00"),
    delivery: { ...bpHamra.delivery, zones: [{ id: "z1", km: 3, fee: 1.5, min: 12, time: [25, 35] }, { id: "z2", km: 6, fee: 2.5, min: 18, time: [35, 50] }, { id: "z3", km: 9, fee: 4, min: 25, time: [45, 65] }], areas: areasFrom({ lat: 33.9808, lng: 35.6178 }) } },
];

export const juniper: Store = {
  slug: "junipercoffee", brandName: t("Juniper Coffee", "جونيبر كوفي"), businessType: "coffee", logo: img("logo-juniper"), cover: img("cappuccino"),
  branding: { theme: "sage", logoCols: ["#4E6E4F", "#8A6A3B", "#C9B48A"], custom: { bg: "#F7F7EF", ink: "#1E2414", accent: "#4E6E4F" }, layout: "list", font: 4, corners: "round", cover: true, header: "both" },
  announcement: t("New: iced matcha with oat milk", "جديد: ماتشا مثلجة مع حليب الشوفان"),
  branch: {
    id: "badaro", name: t("Badaro", "بدارو"), link: "dinelabs.co/junipercoffee", address: t("Badaro Street, Beirut", "شارع بدارو، بيروت"), lat: 33.8735, lng: 35.5170, phone: "+961 1 388 410", whatsapp: "+961 70 410 220",
    instagram: "@junipercoffee.lb", country: "Lebanon", currency: USD, languages: ["en", "ar"],
    hours: week("07:00", "20:00"), special: [], status: { kind: "open" },
    pickup: { on: true, readyMin: 10 },
    delivery: { on: true, zones: [{ id: "z1", km: 2.5, fee: 1, min: 8, time: [20, 30] }, { id: "z2", km: 4.5, fee: 2, min: 12, time: [30, 40] }], areas: areasFrom({ lat: 33.8735, lng: 35.5170 }) },
    dinein: { on: true, tables: 8 }, tips: { on: true, pcts: [5, 10, 15] }, plan: "premium",
  },
  categories: [{ id: "coffee", name: t("Coffee", "قهوة"), featured: true }, { id: "iced", name: t("Iced", "مثلّج") }, { id: "matcha", name: t("Matcha & tea", "ماتشا وشاي") }, { id: "bakery", name: t("Bakery", "مخبوزات") }],
  products: [
    P("espresso", t("Espresso", "إسبريسو"), 2.5, ["coffee"], { photo: img("espresso"), desc: t("A double shot with a rich crema.", "شوت مزدوج بكريما غنية."), addons: ["shots", "sugar"], popular: true }),
    P("cappuccino", t("Cappuccino", "كابتشينو"), 4, ["coffee"], { photo: img("cappuccino"), desc: t("Espresso, steamed milk and a thick foam cap.", "إسبريسو، حليب مبخّر ورغوة كثيفة."), addons: milkDrink, popular: true }),
    P("latte", t("Caffè Latte", "كافيه لاتيه"), 4.25, ["coffee"], { desc: t("Espresso with silky steamed milk.", "إسبريسو مع حليب مبخّر ناعم."), addons: milkDrink }),
    P("flatwhite", t("Flat White", "فلات وايت"), 4.25, ["coffee"], { desc: t("Two ristretto shots, velvety milk.", "شوتان ريستريتو مع حليب مخملي."), addons: milkDrink }),
    P("americano", t("Americano", "أمريكانو"), 3, ["coffee"], { addons: ["size", "sugar"] }),
    P("icedcaramel", t("Iced Caramel Latte", "لاتيه كراميل مثلّج"), 5.5, ["iced"], { photo: img("iced-caramel-latte"), desc: t("Espresso, milk and house caramel over ice.", "إسبريسو وحليب وكراميل منزلي مع الثلج."), addons: milkDrink, popular: true }),
    P("icedamericano", t("Iced Americano", "أمريكانو مثلّج"), 3.5, ["iced"], { addons: ["size", "sugar"] }),
    P("icedmatcha", t("Iced Matcha Latte", "ماتشا لاتيه مثلّجة"), 5.75, ["matcha"], { photo: img("iced-matcha"), desc: t("Ceremonial matcha, milk, over ice.", "ماتشا فاخرة مع الحليب والثلج."), addons: milkDrink, labels: ["New"], popular: true }),
    P("tea", t("Fresh Mint Tea", "شاي بالنعناع"), 2.75, ["matcha"], { addons: ["sugar"], labels: ["Vegan"] }),
    P("croissant", t("Butter Croissant", "كرواسون بالزبدة"), 2.75, ["bakery"], { desc: t("Baked every morning.", "يُخبز كل صباح."), labels: ["Vegetarian"] }),
    P("waffle", t("Triple Chocolate Waffle", "وافل بثلاث شوكولا"), 7, ["bakery"], { photo: img("choc-waffle"), desc: t("Belgian waffle, dark, milk and white chocolate.", "وافل بلجيكي مع شوكولا داكنة وبالحليب وبيضاء."), labels: ["Vegetarian"] }),
    P("banana", t("Banana Bread", "كعكة الموز"), 3.5, ["bakery"], { labels: ["Vegetarian"], stock: { until: "time", at: "14:00" } }),
  ],
  addonGroups: coffeeAddons,
  promotions: [{ id: "morning", kind: "code", code: "MORNING", value: 1, label: t("$1 off", "خصم 1$") }],
};

export const STORES = [blockParty, juniper];
