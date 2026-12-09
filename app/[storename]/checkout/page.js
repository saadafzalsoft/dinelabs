'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';

import SearchSelect from '../../components/SearchSelect';
import { checkIfStoreOpen } from '../../../lib/timezone';
import { getThemeCss, sanitizeHref } from '../../../lib/theme';
import { PHONE_CODES } from '../../../lib/constants';

export default function CheckoutPage() {
  const router = useRouter();
  const { storename } = useParams();
  const searchParams = useSearchParams();
  const tableParam = searchParams ? searchParams.get('table') : '';

  // Loading and State
  const [loading, setLoading] = useState(true);
  const [storeError, setStoreError] = useState('');
  const [tenant, setTenant] = useState(null);
  const [cart, setCart] = useState([]);
  const [mode, setMode] = useState('dine-in'); // 'dine-in' | 'pickup' | 'delivery'
  const [tableNo, setTableNo] = useState('');
  const [tablesList, setTablesList] = useState([]); // Dine-in physical tables
  
  // Form fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  
  // Phone inputs
  const [countryCode, setCountryCode] = useState('+961');
  const [phoneNum, setPhoneNum] = useState('');

  // Delivery fields split
  const [city, setCity] = useState('');
  const [street, setStreet] = useState('');
  const [building, setBuilding] = useState('');
  const [floor, setFloor] = useState('');
  const [instructions, setInstructions] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState('');

  const [paymentMethod, setPaymentMethod] = useState('cash-on-arrival'); // 'cash-on-arrival' | 'pay-at-counter' | 'billed-to-room'
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [lang, setLang] = useState('en');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoError, setPromoError] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);

  // Sync document direction with language
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const dir = lang === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.dir = dir;
      document.body.dir = dir;
    }
  }, [lang]);

  // Translation dictionary
  const dict = {
    en: { backToMenu: 'Back to Menu', checkout: 'Checkout', yourInfo: 'Your Information', name: 'Name', phone: 'Phone Number', email: 'Email', city: 'City', street: 'Street name', building: 'Building name / no.', floor: 'Floor', instructions: 'Instructions for driver (Optional)', deliveryArea: 'Delivery Area', ourLocation: 'Our Location', getDirections: 'Get Directions', pickupInfo: 'Your pick-up information', dineInInfo: 'Your dine-in information', selectTable: 'Select Table', orderSummary: 'Order Summary', subtotal: 'Subtotal', deliveryFee: 'Delivery Fee', total: 'Total', placeOrder: 'Place Order', placing: 'Placing...', shopClosed: 'The shop is closed. No orders are being accepted at this time.', paymentMethod: 'Payment method', cashOnArrival: 'Cash on arrival', payAtCounter: 'Pay at counter', billedToRoom: 'Billed to room', standard: 'Standard', table: 'Table', fullName: 'Full name', emailAddress: 'Email Address', cityPlaceholder: 'City', streetPlaceholder: 'Street name', buildingPlaceholder: 'Building name or number', floorPlaceholder: 'Floor level', instructionsPlaceholder: 'e.g. Ring the second bell', getDirectionsGmaps: 'Get Directions on Google Maps', pickupAddressNotAvailable: 'Pickup address is not available yet. Please contact the store directly for pickup location details.', autoScanTable: 'Table number auto-scanned', selectZonePlaceholder: 'Search & select your delivery area...', in: 'In', mins: 'mins', fullNameRequired: 'Full Name is required', phoneRequired: 'Phone Number is required', emailRequired: 'Email Address is required', selectAreaRequired: 'Please select your delivery area', addressRequired: 'All delivery address details (City, Street, Building, Floor) are required', minOrderWarning: 'Minimum order value for delivery is {min}. Your subtotal is {sub}.', no: 'No' },
    ar: { backToMenu: 'العودة إلى القائمة', checkout: 'الدفع', yourInfo: 'معلوماتك', name: 'الاسم', phone: 'رقم الهاتف', email: 'البريد الإلكتروني', city: 'المدينة', street: 'اسم الشارع', building: 'اسم المبنى / رقمه', floor: 'الطابق', instructions: 'تعليمات للسائق (اختياري)', deliveryArea: 'منطقة التوصيل', ourLocation: 'موقعنا', getDirections: 'الحصول على الاتجاهات', pickupInfo: 'معلومات الاستلام', dineInInfo: 'معلومات تناول الطعام', selectTable: 'اختر الطاولة', orderSummary: 'ملخص الطلب', subtotal: 'المجموع الفرعي', deliveryFee: 'رسوم التوصيل', total: 'الإجمالي', placeOrder: 'تأكيد الطلب', placing: 'جارٍ التأكيد...', shopClosed: 'المتجر مغلق. لا يتم قبول طلبات في الوقت الحالي.', paymentMethod: 'طريقة الدفع', cashOnArrival: 'الدفع عند الوصول', payAtCounter: 'الدفع عند الكاونتر', billedToRoom: 'على حساب الغرفة', standard: 'اعتيادي', table: 'طاولة', fullName: 'الاسم الكامل', emailAddress: 'عنوان البريد الإلكتروني', cityPlaceholder: 'المدينة', streetPlaceholder: 'اسم الشارع', buildingPlaceholder: 'اسم المبنى أو رقمه', floorPlaceholder: 'الطابق', instructionsPlaceholder: 'مثال: رن الجرس الثاني', getDirectionsGmaps: 'الحصول على الاتجاهات على خرائط جوجل', pickupAddressNotAvailable: 'عنوان الاستلام غير متوفر بعد. يرجى الاتصال بالمتجر مباشرة للحصول على تفاصيل موقع الاستلام.', autoScanTable: 'تم تسجيل رقم الطاولة تلقائياً', selectZonePlaceholder: 'ابحث واختر منطقة التوصيل الخاصة بك...', in: 'خلال', mins: 'دقيقة', fullNameRequired: 'الاسم الكامل مطلوب', phoneRequired: 'رقم الهاتف مطلوب', emailRequired: 'البريد الإلكتروني مطلوب', selectAreaRequired: 'يرجى اختيار منطقة التوصيل', addressRequired: 'جميع تفاصيل عنوان التوصيل (المدينة، الشارع، المبنى، الطابق) مطلوبة', minOrderWarning: 'الحد الأدنى لقيمة الطلب للتوصيل هو {min}. مجموعك الفرعي هو {sub}.', no: 'بدون' },
    ru: { backToMenu: 'Назад в меню', checkout: 'Оформление', yourInfo: 'Ваша информация', name: 'Имя', phone: 'Телефон', email: 'Эл. почта', city: 'Город', street: 'Улица', building: 'Дом', floor: 'Этаж', instructions: 'Инструкции для курьера (необязательно)', deliveryArea: 'Зона доставки', ourLocation: 'Наш адрес', getDirections: 'Маршрут', pickupInfo: 'Данные для самовывоза', dineInInfo: 'Данные для зала', selectTable: 'Выберите столик', orderSummary: 'Итого заказа', subtotal: 'Подытог', deliveryFee: 'Доставка', total: 'Итого', placeOrder: 'Оформить заказ', placing: 'Оформляем...', shopClosed: 'Ресторан закрыт. В настоящее время заказы не принимаются.', paymentMethod: 'Способ оплаты', cashOnArrival: 'Наличные при доставке', payAtCounter: 'Оплата на кассе', billedToRoom: 'На номер', standard: 'Стандартно', table: 'Столик', fullName: 'Полное имя', emailAddress: 'Адрес эл. почты', cityPlaceholder: 'Город', streetPlaceholder: 'Название улицы', buildingPlaceholder: 'Название или номер дома', floorPlaceholder: 'Этаж', instructionsPlaceholder: 'Например, позвоните во второй звонок', getDirectionsGmaps: 'Маршрут на Google Maps', pickupAddressNotAvailable: 'Адрес самовывоза пока не указан рестораном.', autoScanTable: 'Столик отсканирован автоматически', selectZonePlaceholder: 'Поиск и выбор зоны доставки...', in: 'Через', mins: 'мин', fullNameRequired: 'Необходимо указать полное имя', phoneRequired: 'Необходимо указать номер телефона', emailRequired: 'Необходимо указать адрес эл. почты', selectAreaRequired: 'Пожалуйста, выберите зону доставки', addressRequired: 'Необходимо указать все данные адреса доставки (город, улица, дом, этаж)', minOrderWarning: 'Минимальная сумма заказа для доставки: {min}. Ваш подытог: {sub}.', no: 'Без' },
    es: { backToMenu: 'Volver al menú', checkout: 'Pago', yourInfo: 'Tu información', name: 'Nombre', phone: 'Teléfono', email: 'Correo electrónico', city: 'Ciudad', street: 'Calle', building: 'Edificio', floor: 'Piso', instructions: 'Instrucciones para el conductor (Opcional)', deliveryArea: 'Zona de entrega', ourLocation: 'Nuestra ubicación', getDirections: 'Obtener indicaciones', pickupInfo: 'Info de recogida', dineInInfo: 'Info para comer aquí', selectTable: 'Seleccionar mesa', orderSummary: 'Resumen del pedido', subtotal: 'Subtotal', deliveryFee: 'Envío', total: 'Total', placeOrder: 'Realizar pedido', placing: 'Realizando...', shopClosed: 'La tienda está cerrada. No se aceptan pedidos en este momento.', paymentMethod: 'Método de pago', cashOnArrival: 'Efectivo al llegar', payAtCounter: 'Pagar en caja', billedToRoom: 'Cargo a habitación', standard: 'Estándar', table: 'Mesa', fullName: 'Nombre completo', emailAddress: 'Correo electrónico', cityPlaceholder: 'Ciudad', streetPlaceholder: 'Nombre de calle', buildingPlaceholder: 'Nombre o número de edificio', floorPlaceholder: 'Piso', instructionsPlaceholder: 'Ej. Tocar el segundo timbre', getDirectionsGmaps: 'Ver en Google Maps', pickupAddressNotAvailable: 'Dirección de recogida no disponible por el momento.', autoScanTable: 'Mesa auto-escaneada', selectZonePlaceholder: 'Buscar y seleccionar zona de entrega...', in: 'En', mins: 'min', fullNameRequired: 'El nombre completo es requerido', phoneRequired: 'El número de teléfono es requerido', emailRequired: 'El correo electrónico es requerido', selectAreaRequired: 'Por favor seleccione su zona de entrega', addressRequired: 'Todos los detalles de la dirección de entrega (Ciudad, Calle, Edificio, Piso) son requeridos', minOrderWarning: 'El valor mínimo de pedido para entrega es {min}. Su subtotal es {sub}.', no: 'Sin' },
    fr: { backToMenu: 'Retour au menu', checkout: 'Paiement', yourInfo: 'Vos informations', name: 'Nom', phone: 'Téléphone', email: 'E-mail', city: 'Ville', street: 'Rue', building: 'Bâtiment', floor: 'Étage', instructions: 'Instructions pour le livreur (Facultatif)', deliveryArea: 'Zone de livraison', ourLocation: 'Notre adresse', getDirections: 'Itinéraire', pickupInfo: 'Infos retrait', dineInInfo: 'Infos sur place', selectTable: 'Choisir une table', orderSummary: 'Résumé de la commande', subtotal: 'Sous-total', deliveryFee: 'Frais de livraison', total: 'Total', placeOrder: 'Passer la commande', placing: 'Envoi...', shopClosed: 'Le restaurant est fermé. Aucun ordre n\'est accepté pour le moment.', paymentMethod: 'Mode de paiement', cashOnArrival: 'Espèces à la livraison', payAtCounter: 'Payer au comptoir', billedToRoom: 'Facturé à la chambre', standard: 'Standard', table: 'Table', fullName: 'Nom complet', emailAddress: 'Adresse e-mail', cityPlaceholder: 'Ville', streetPlaceholder: 'Nom de rue', buildingPlaceholder: 'Nom ou numéro de bâtiment', floorPlaceholder: 'Étage', instructionsPlaceholder: 'Ex. Sonner à la deuxième cloche', getDirectionsGmaps: 'Itinéraire sur Google Maps', pickupAddressNotAvailable: 'Adresse de retrait non disponible pour le moment.', autoScanTable: 'Table auto-scannée', selectZonePlaceholder: 'Rechercher et sélectionner la zone de livraison...', in: 'Dans', mins: 'min', fullNameRequired: 'Le nom complet est obligatoire', phoneRequired: 'Le numéro de téléphone est obligatoire', emailRequired: 'L\'adresse e-mail est obligatoire', selectAreaRequired: 'Veuillez sélectionner votre zone de livraison', addressRequired: 'Tous les détails de l\'adresse de livraison (ville, rue, bâtiment, étage) sont obligatoires', minOrderWarning: 'Le montant minimum de commande pour la livraison est de {min}. Votre sous-total est de {sub}.', no: 'Sans' },
    de: { backToMenu: 'Zurück zum Menü', checkout: 'Kasse', yourInfo: 'Ihre Informationen', name: 'Name', phone: 'Telefon', email: 'E-Mail', city: 'Stadt', street: 'Straße', building: 'Gebäude', floor: 'Stockwerk', instructions: 'Anweisungen für den Fahrer (Optional)', deliveryArea: 'Liefergebiet', ourLocation: 'Unser Standort', getDirections: 'Wegbeschreibung', pickupInfo: 'Abholinformationen', dineInInfo: 'Vor-Ort-Informationen', selectTable: 'Tisch auswählen', orderSummary: 'Bestellübersicht', subtotal: 'Zwischensumme', deliveryFee: 'Liefergebühr', total: 'Gesamt', placeOrder: 'Bestellung aufgeben', placing: 'Wird bestellt...', shopClosed: 'Das Restaurant is geschlossen. Zurzeit werden keine Bestellungen angenommen.', paymentMethod: 'Zahlungsmethode', cashOnArrival: 'Barzahlung bei Lieferung', payAtCounter: 'An der Kasse zahlen', billedToRoom: 'Auf Zimmer buchen', standard: 'Standard', table: 'Tisch', fullName: 'Vollständiger Name', emailAddress: 'E-Mail-Adresse', cityPlaceholder: 'Stadt', streetPlaceholder: 'Straßenname', buildingPlaceholder: 'Gebäudename oder -nummer', floorPlaceholder: 'Etage', instructionsPlaceholder: 'z.B. Zweite Klingel läuten', getDirectionsGmaps: 'Wegbeschreibung auf Google Maps', pickupAddressNotAvailable: 'Abholadresse ist noch nicht verfügbar.', autoScanTable: 'Tischnummer automatisch gescannt', selectZonePlaceholder: 'Liefergebiet suchen und auswählen...', in: 'In', mins: 'Min.', fullNameRequired: 'Vollständiger Name ist erforderlich', phoneRequired: 'Telefonnummer ist erforderlich', emailRequired: 'E-Mail-Adresse ist erforderlich', selectAreaRequired: 'Bitte wählen Sie Ihr Liefergebiet aus', addressRequired: 'Alle Details zur Lieferadresse (Stadt, Straße, Gebäude, Etage) sind erforderlich', minOrderWarning: 'Der Mindestbestellwert für die Lieferung beträgt {min}. Ihre Zwischensumme beträgt {sub}.', no: 'Ohne' },
    it: { backToMenu: 'Torna al menu', checkout: 'Cassa', yourInfo: 'Le tue informazioni', name: 'Nome', phone: 'Telefono', email: 'Email', city: 'Città', street: 'Via', building: 'Edificio', floor: 'Piano', instructions: 'Istruzioni per il corriere (Facoltativo)', deliveryArea: 'Zona di consegna', ourLocation: 'La nostra posizione', getDirections: 'Indicazioni stradali', pickupInfo: 'Info ritiro', dineInInfo: 'Info per mangiare al ristorante', selectTable: 'Seleziona tavolo', orderSummary: 'Riepilogo ordine', subtotal: 'Subtotale', deliveryFee: 'Spese di consegna', total: 'Totale', placeOrder: 'Conferma ordine', placing: 'Invio...', shopClosed: 'Il ristorante è chiuso. Non si accettano ordini al momento.', paymentMethod: 'Metodo di pagamento', cashOnArrival: 'Contanti alla consegna', payAtCounter: 'Pagamento al bancone', billedToRoom: 'Addebito in camera', standard: 'Standard', table: 'Tavolo', fullName: 'Nome completo', emailAddress: 'Indirizzo email', cityPlaceholder: 'Città', streetPlaceholder: 'Nome della via', buildingPlaceholder: 'Nome o numero dell\'edificio', floorPlaceholder: 'Piano', instructionsPlaceholder: 'Es. Suonare al secondo campanello', getDirectionsGmaps: 'Indicazioni su Google Maps', pickupAddressNotAvailable: 'Indirizzo di ritiro non disponibile al momento.', autoScanTable: 'Tavolo scansionato automaticamente', selectZonePlaceholder: 'Cerca e seleziona la zona di consegna...', in: 'In', mins: 'min', fullNameRequired: 'Il nome completo è richiesto', phoneRequired: 'Il numero di telefono è richiesto', emailRequired: 'L\'indirizzo email è richiesto', selectAreaRequired: 'Seleziona la zona di consegna', addressRequired: 'Tutti i dettagli dell\'indirizzo di consegna (Città, Via, Edificio, Piano) sono richiesti', minOrderWarning: 'Il valore minimo dell\'ordine per la consegna è {min}. Il tuo totale parziale è {sub}.', no: 'Senza' },
    ka: { backToMenu: 'მენიუში დაბრუნება', checkout: 'შეკვეთის გაფორმება', yourInfo: 'თქვენი ინფორმაცია', name: 'სახელი', phone: 'ტელეფონი', email: 'ელ. ფოსტა', city: 'ქალაქი', street: 'ქუჩა', building: 'შენობა', floor: 'სართული', instructions: 'ინსტრუქციები მძღოლისთვის (არჩევითი)', deliveryArea: 'მიტანის ზონა', ourLocation: 'ჩვენი მისამართი', getDirections: 'მიმართულების მიღება', pickupInfo: 'წაღების ინფორმაცია', dineInInfo: 'ადგილზე ჭამის ინფორმაცია', selectTable: 'მაგიდის არჩევა', orderSummary: 'შეკვეთის შეჯამება', subtotal: 'ქვეჯამი', deliveryFee: 'მიტანის საფასური', total: 'ჯამი', placeOrder: 'შეკვეთის გაფორმება', placing: 'მიმდინარეობს...', shopClosed: 'რესტორანი დახურულია. შეკვეთები ამჟამად არ მიიღება.', paymentMethod: 'გადახდის მეთოდი', cashOnArrival: 'ნაღდი ანგარიშსწორება', payAtCounter: 'გადახდა სალაროში', billedToRoom: 'ოთახზე ჩაწერა', standard: 'სტანდარტული', table: 'მაგიდა', fullName: 'სრული სახელი', emailAddress: 'ელ. ფოსტის მისამართი', cityPlaceholder: 'ქალაქი', streetPlaceholder: 'ქუჩის სახელი', buildingPlaceholder: 'შენობის სახელი ან ნომერი', floorPlaceholder: 'სართული', instructionsPlaceholder: 'მაგ. დარეკეთ მეორე ზარზე', getDirectionsGmaps: 'მიმართულებები Google Maps-ზე', pickupAddressNotAvailable: 'მისამართი წაღებისთვის ჯერ არ არის ხელმისაწვდომი.', autoScanTable: 'მაგიდის ნომერი სკანირებულია', selectZonePlaceholder: 'მოძებნეთ და აირჩიეთ მიტანის ზონა...', in: 'შემდეგ', mins: 'წთ', fullNameRequired: 'სახელი სავალდებულოა', phoneRequired: 'ტელეფონის ნომერი სავალდებულოა', emailRequired: 'ელ. ფოსტა სავალდებულოა', selectAreaRequired: 'გთხოვთ აირჩიოთ მიტანის ზონა', addressRequired: 'სავალდებულოა მიტანის მისამართის ყველა დეტალი (ქალაქი, ქუჩა, შენობა, სართული)', minOrderWarning: 'მიწოდების მინიმალური შეკვეთის ღირებულებაა {min}. თქვენი ქვეჯამია {sub}.', no: 'გარეშე' },
  };
  const d = dict[lang] || dict.en;

  const resolveText = (val) => {
    if (!val) return '';
    if (typeof val === 'string') return val;
    return val[lang] || val['en'] || val['ar'] || Object.values(val)[0] || '';
  };

  const handleModeChange = (newMode) => {
    setMode(newMode);
    localStorage.setItem(`dinelabs_mode_${storename}`, newMode);
  };

  // Set dynamic favicon based on store logo
  useEffect(() => {
    if (typeof window !== 'undefined' && tenant?.logoUrl) {
      let link = document.querySelector("link[rel~='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.getElementsByTagName('head')[0].appendChild(link);
      }
      link.href = tenant.logoUrl;
    }
    if (typeof window !== 'undefined' && tenant) {
      let styleEl = document.getElementById('dl-dynamic-theme');
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'dl-dynamic-theme';
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = getThemeCss(tenant);
    }
  }, [tenant]);

  // Fetch tenant info and load cart from localStorage on mount
  useEffect(() => {
    async function init() {
      const savedLang = typeof window !== 'undefined' ? localStorage.getItem(`dinelabs_lang_${storename}`) : null;
      if (savedLang) setLang(savedLang);
      try {
        const savedCust = typeof window !== 'undefined' ? localStorage.getItem(`dinelabs_customer_${storename}`) : null;
        if (savedCust) {
          const c = JSON.parse(savedCust);
          if (c.name) setName(c.name);
          if (c.email) setEmail(c.email);
          if (c.countryCode) setCountryCode(c.countryCode);
          if (c.phoneNum) setPhoneNum(c.phoneNum);
          if (c.city) setCity(c.city);
          if (c.street) setStreet(c.street);
          if (c.building) setBuilding(c.building);
          if (c.floor) setFloor(c.floor);
          if (c.instructions) setInstructions(c.instructions);
        }
      } catch (e) {
        console.error('Error loading saved customer data', e);
      }

      let loadedTenant = null;
      try {
        const settingsRes = await fetch(`/api/tenant/settings?tenantSlug=${encodeURIComponent(storename)}`);
        if (settingsRes.ok) {
          const t = await settingsRes.json();
          loadedTenant = t;
          if (t.status && t.status !== 'active') {
            setStoreError('This store is currently unavailable for ordering.');
          }
          setTenant(t);
          if (t.deliveryMode === 'custom' && Array.isArray(t.deliveryZones) && t.deliveryZones.length > 0) {
            setSelectedZoneId(prev => prev || t.deliveryZones[0].id || '');
          }
          const ctry = String(t.country || '').trim();
          const ctryMap = { Lebanon: '+961', 'United Arab Emirates': '+971', 'Saudi Arabia': '+966', Germany: '+49', France: '+33', 'United Kingdom': '+44', 'United States': '+1', Qatar: '+974', Kuwait: '+965', Jordan: '+962', Egypt: '+20', Cyprus: '+357' };
          const isoMatch = PHONE_CODES.find(p => p.label.startsWith(ctry.toUpperCase() + ' '));
          const defCode = ctryMap[ctry] || (isoMatch && isoMatch.value);
          if (defCode) setCountryCode(defCode);
        } else {
          setStoreError('Store not found.');
        }
      } catch (err) {
        console.error('Error fetching tenant settings', err);
        setStoreError('Could not load store information.');
      }

      // Fetch physical tables for Dine-in interactive layouts
      let loadedTables = [];
      try {
        const tablesRes = await fetch(`/api/tables?tenantSlug=${storename}`);
        if (tablesRes.ok) {
          loadedTables = await tablesRes.json();
          setTablesList(loadedTables);
        }
      } catch (err) {
        console.error('Failed fetching tables', err);
      }

      // Load cart
      const savedCart = localStorage.getItem(`dinelabs_cart_${storename}`);
      if (savedCart) {
        try {
          const parsed = JSON.parse(savedCart);
          setCart(parsed);
          if (parsed.length === 0) {
            router.push(`/${storename}`);
          }
        } catch (e) {
          router.push(`/${storename}`);
        }
      } else {
        router.push(`/${storename}`);
      }

      // Load modes
      let currentTable = '';
      if (tableParam) {
        try {
          currentTable = decodeURIComponent(tableParam);
        } catch (e) {
          currentTable = tableParam;
        }
        setTableNo(currentTable);
        localStorage.setItem(`dinelabs_table_${storename}`, currentTable);
      } else {
        const savedTable = localStorage.getItem(`dinelabs_table_${storename}`);
        if (savedTable) {
          currentTable = savedTable;
          setTableNo(savedTable);
        }
      }

      let nextMode = 'dine-in';
      const savedMode = localStorage.getItem(`dinelabs_mode_${storename}`);
      const modes = loadedTenant?.enabledModes || { dineIn: true, pickup: true, delivery: true };
      const isModeEnabled = (m) => (m === 'dine-in' ? !!modes.dineIn : m === 'pickup' ? !!modes.pickup : m === 'delivery' ? !!modes.delivery : false);
      if (currentTable && modes.dineIn) {
        nextMode = savedMode && isModeEnabled(savedMode) ? savedMode : 'dine-in';
      } else if (savedMode && savedMode !== 'dine-in' && isModeEnabled(savedMode)) {
        nextMode = savedMode;
      } else if (modes.pickup) {
        nextMode = 'pickup';
      } else if (modes.delivery) {
        nextMode = 'delivery';
      } else if (modes.dineIn) {
        nextMode = 'dine-in';
      }
      setMode(nextMode);

      if (nextMode === 'dine-in' && !currentTable && loadedTables?.length > 0) {
        const availableTable = loadedTables.find(t => !t.isBooked);
        setTableNo(availableTable ? availableTable.name : loadedTables[0].name);
      }

      setLoading(false);
    }
    init();
  }, [storename, router, tableParam]);

  // Persist customer form data to localStorage on change
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const data = { name, email, countryCode, phoneNum, city, street, building, floor, instructions };
    localStorage.setItem(`dinelabs_customer_${storename}`, JSON.stringify(data));
  }, [name, email, countryCode, phoneNum, city, street, building, floor, instructions, storename]);

  // Check if store is paused or closed in store's local timezone
  const isClosed = tenant
    ? (Boolean(tenant.pausedUntil && new Date(tenant.pausedUntil) > new Date()) || !checkIfStoreOpen(tenant.openingHours, tenant.country, tenant.timezone, tenant.specialDates))
    : false;

  // Dynamic price formatter using comma decimal separator: LBP XX,XX or $XX,XX
  const formatPrice = (amount) => {
    const currency = tenant?.baseCurrency || 'USD';
    const currencySymbols = {
      USD: '$',
      EUR: '€',
      GBP: '£',
      LBP: 'LBP ',
      AED: 'AED ',
      SAR: 'SR ',
      QAR: 'QR ',
      KWD: 'KD ',
      BHD: 'BD ',
      OMR: 'RO '
    };
    const symbol = currencySymbols[currency] || (currency + ' ');
    const formattedAmount = currency === 'LBP' 
      ? parseFloat(amount).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      : parseFloat(amount).toFixed(2).replace('.', ',');
    return `${symbol}${formattedAmount}`;
  };

  const getCurrencyLabel = () => {
    return tenant?.baseCurrency || 'USD';
  };

  const subtotal = cart.reduce((acc, item) => acc + item.totalPrice, 0);

  const selectedZone = tenant?.deliveryMode === 'custom' && tenant?.deliveryZones
    ? tenant.deliveryZones.find(z => z.id === selectedZoneId)
    : null;

  // Delivery fee read from tenant settings (manager configurable)
  const rawDeliveryFee = mode === 'delivery' 
    ? (tenant?.deliveryMode === 'custom' 
      ? (selectedZone?.fee || 0) 
      : (tenant?.deliveryFee || 0)) 
    : 0.00;

  const deliveryFee = appliedPromo?.freeDelivery ? 0.00 : rawDeliveryFee;
  const discountAmount = appliedPromo ? Math.min(subtotal, Number(appliedPromo.discountAmount || 0)) : 0;
  const total = Math.max(0, subtotal + deliveryFee - discountAmount);

  const handleApplyPromo = async () => {
    if (!promoInput.trim()) return;
    setPromoLoading(true);
    setPromoError('');
    try {
      const res = await fetch('/api/promotions/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantSlug: storename,
          code: promoInput.trim(),
          subtotal,
          type: mode,
          items: cart.map(i => ({ productId: i.productId || i._id || i.id, totalPrice: i.totalPrice })),
        })
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setPromoError(data.error || 'Invalid promo code');
        setAppliedPromo(null);
      } else {
        setAppliedPromo(data.promo);
        setPromoError('');
      }
    } catch (e) {
      setPromoError('Could not validate promo code');
    } finally {
      setPromoLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (isClosed) {
      setErrorMessage(d.shopClosed || 'The shop is closed. No orders are being accepted at this time.');
      return;
    }

    // Field validation
    if (!name.trim()) {
      setErrorMessage(d.fullNameRequired || 'Full Name is required');
      return;
    }
    if (!phoneNum.trim()) {
      setErrorMessage(d.phoneRequired || 'Phone Number is required');
      return;
    }
    if (!email.trim()) {
      setErrorMessage(d.emailRequired || 'Email Address is required');
      return;
    }

    if (mode === 'delivery') {
      if (tenant?.deliveryMode === 'custom' && !selectedZoneId) {
        setErrorMessage(d.selectAreaRequired || 'Please select your delivery area');
        return;
      }
      if (!city.trim() || !street.trim() || !building.trim() || !floor.trim()) {
        setErrorMessage(d.addressRequired || 'All delivery address details (City, Street, Building, Floor) are required');
        return;
      }
      const minOrder = tenant.minOrderValue || 0;
      if (subtotal < minOrder) {
        const warning = (d.minOrderWarning || 'Minimum order value for delivery is {min}. Your subtotal is {sub}.')
          .replace('{min}', formatPrice(minOrder))
          .replace('{sub}', formatPrice(subtotal));
        setErrorMessage(warning);
        return;
      }
    }

    setSubmitting(true);
    setErrorMessage('');

    // Compile combined address for delivery
    const combinedAddress = mode === 'delivery'
      ? `${selectedZone ? `[Area: ${selectedZone.name}] ` : ''}${city.trim()}, ${street.trim()}, ${building.trim()}, Floor ${floor.trim()}${instructions.trim() ? ` (Instructions: ${instructions.trim()})` : ''}`
      : '';

    // Compile phone with country code
    const fullPhone = `${countryCode} ${phoneNum.trim()}`;

    try {
      const orderPayload = {
        tenantSlug: storename,
        type: mode,
        customer: {
          name: name.trim(),
          phone: fullPhone,
          email: email.trim(),
          address: combinedAddress,
          tableNo: mode === 'dine-in' ? tableNo : null
        },
        items: cart.map(item => ({
          productId: item.productId || item._id || item.id,
          name: item.name,
          price: item.basePrice,
          quantity: item.quantity,
          size: item.size,
          addons: item.addons,
          removedIngredients: item.removedIngredients,
          notes: item.notes || '',
          priceCalculated: item.unitPrice
        })),
        selectedZoneId: mode === 'delivery' && tenant?.deliveryMode === 'custom' ? selectedZoneId : '',
        paymentMethod,
        subtotal,
        deliveryFee,
        discount: discountAmount,
        promoCode: appliedPromo?.code || '',
        total,
        language: lang
      };

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderPayload)
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to place order');
      }

      // Clear cart
      localStorage.removeItem(`dinelabs_cart_${storename}`);
      
      // Redirect to confirmation screen
      router.push(`/${storename}/confirmation/${data.order._id}`);
    } catch (err) {
      setErrorMessage(err.message || 'Error occurred while placing order. Please try again.');
      setSubmitting(false);
    }
  };

  if (storeError && !loading) {
    return (
      <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="main-viewport" style={{ backgroundColor: 'var(--bg-secondary)', minHeight: '100vh', padding: '80px 20px', textAlign: 'center' }}>
        <div style={{ maxWidth: '460px', margin: '0 auto', backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', padding: '32px', border: '1px solid var(--border-light)' }}>
          <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.35rem', fontWeight: '800', marginBottom: '12px' }}>{storeError}</h2>
          <Link href={`/${storename}`} className="checkout-btn" style={{ display: 'inline-flex', textDecoration: 'none', padding: '12px 24px', borderRadius: '12px', marginTop: '12px' }}>
            {d.backToMenu || 'Back to Menu'}
          </Link>
        </div>
      </div>
    );
  }

  if (loading || !tenant) {
    return (
      <div className="main-viewport" style={{ backgroundColor: 'var(--bg-secondary)', minHeight: '100vh', padding: '40px 20px' }}>
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
          {/* Header Back button skeleton */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
            <div className="skeleton" style={{ width: '120px', height: '24px', borderRadius: '8px' }} />
            <div className="skeleton" style={{ width: '180px', height: '36px', borderRadius: '12px' }} />
          </div>

          <div className="checkout-grid" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '32px', alignItems: 'start' }}>
            {/* Left form skeleton */}
            <div className="checkout-left" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div className="skeleton" style={{ width: '100%', height: '56px', borderRadius: '16px' }} />
              <div className="card" style={{ padding: '24px', backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', border: '1px solid var(--border-light)' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div className="skeleton" style={{ width: '200px', height: '24px', borderRadius: '6px', marginBottom: '8px' }} />
                  <div className="skeleton" style={{ width: '100%', height: '40px', borderRadius: '8px' }} />
                  <div className="skeleton" style={{ width: '100%', height: '40px', borderRadius: '8px' }} />
                  <div className="skeleton" style={{ width: '100%', height: '40px', borderRadius: '8px' }} />
                </div>
              </div>
            </div>

            {/* Right summary skeleton */}
            <div className="checkout-right" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div className="card" style={{ padding: '24px', backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', border: '1px solid var(--border-light)' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div className="skeleton" style={{ width: '150px', height: '24px', borderRadius: '6px', marginBottom: '8px' }} />
                  <div className="skeleton" style={{ width: '100%', height: '32px', borderRadius: '8px' }} />
                  <div className="skeleton" style={{ width: '100%', height: '32px', borderRadius: '8px' }} />
                  <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '16px' }}>
                    <div className="skeleton" style={{ width: '100%', height: '40px', borderRadius: '8px' }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="main-viewport" style={{ backgroundColor: 'var(--bg-secondary)', minHeight: '100vh', padding: isClosed ? '80px 20px 40px 20px' : '40px 20px' }}>
      {isClosed && (
        <div className="closed-banner" style={{ 
          position: 'fixed', 
          top: 0, 
          left: 0, 
          right: 0, 
          height: '40px', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: '#f59e0b',
          color: '#000000',
          fontWeight: 'bold',
          zIndex: 1000,
          overflow: 'hidden'
        }}>
          <marquee scrollamount="5" style={{ width: '100%', fontSize: '0.85rem' }}>
            <i className="fa-solid fa-triangle-exclamation" style={{ marginRight: '6px' }}></i> The shop is closed. No orders are being accepted at this time.
          </marquee>
        </div>
      )}
      <style dangerouslySetInnerHTML={{__html: `
        @media (max-width: 992px) {
          .checkout-grid {
            grid-template-columns: 1fr !important;
            gap: 24px !important;
          }
        }
      `}} />
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        
        {/* Header navigation back button */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
          <a href={`/${storename}${tableNo ? `?table=${encodeURIComponent(tableNo)}` : ''}`} style={{ color: 'var(--text-main)', textDecoration: 'none', fontWeight: '700', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
            ← {d.backToMenu || 'Back to Menu'}
          </a>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800' }}>{d.checkout || 'Checkout'}</h1>
        </div>

        {errorMessage && (
          <div style={{ backgroundColor: '#fee2e2', color: '#ef4444', padding: '16px', borderRadius: '12px', marginBottom: '24px', fontWeight: '600', fontSize: '0.9rem' }}>
            <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }}></i> {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="checkout-grid" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '32px', alignItems: 'start' }}>
            
            {/* Left Column: Fulfillment details & customer form info */}
            <div className="checkout-left" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              
              {/* Mode is auto-detected from localStorage — toggle hidden */}
              <div className="delivery-toggle-wrapper" style={{ display: 'none', marginBottom: '20px' }}>
                {tenant.enabledModes?.delivery && (
                  <div 
                    onClick={() => handleModeChange('delivery')}
                    className={`toggle-option ${mode === 'delivery' ? 'active' : ''}`}
                  >
                    <div className="toggle-header" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <i className="fa-solid fa-motorcycle" style={{ fontSize: '14px' }}></i>
                      <span>{d.delivery || 'Delivery'}</span>
                    </div>
                    <div className="toggle-desc">
                      {tenant.deliveryMode === 'custom' && selectedZone
                        ? `${selectedZone.time} ${d.mins || 'mins'}`
                        : `${tenant.waitTimes?.delivery || 30} ${d.mins || 'mins'}`}
                    </div>
                  </div>
                )}
                {tenant.enabledModes?.pickup && (
                  <div 
                    onClick={() => handleModeChange('pickup')}
                    className={`toggle-option ${mode === 'pickup' ? 'active' : ''}`}
                  >
                    <div className="toggle-header" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <i className="fa-solid fa-bag-shopping" style={{ fontSize: '14px' }}></i>
                      <span>{d.pickup || 'Pickup'}</span>
                    </div>
                    <div className="toggle-desc">{tenant.waitTimes?.pickup || 15} {d.mins || 'mins'}</div>
                  </div>
                )}
                {tenant.enabledModes?.dineIn && Boolean(tableNo || tableParam) && (
                  <div 
                    onClick={() => handleModeChange('dine-in')}
                    className={`toggle-option ${mode === 'dine-in' ? 'active' : ''}`}
                  >
                    <div className="toggle-header" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <i className="fa-solid fa-utensils" style={{ fontSize: '14px' }}></i>
                      <span>{d.dineIn || 'Dine-in'}</span>
                    </div>
                    <div className="toggle-desc">{tableNo ? tableNo : (d.table || 'Table')}</div>
                  </div>
                )}
              </div>

              {/* ==========================================
                  SCENARIO 1: DELIVERY CHECKOUT VIEW
                  ========================================== */}
              {mode === 'delivery' && (
                <div style={{ backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', padding: '24px', boxShadow: '0 4px 12px rgba(0,0,0,0.02)', border: '1px solid var(--border-light)' }}>
                  <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.15rem', fontWeight: '800', marginBottom: '16px' }}>
                    {d.yourInfo || 'Your Information'}
                  </h3>

                  {tenant.deliveryMode === 'custom' && (
                    <div className="form-group">
                      <label className="form-label">{d.deliveryArea || 'Delivery Area'}</label>
                      <SearchSelect
                        value={selectedZoneId}
                        onChange={(val) => setSelectedZoneId(val)}
                        options={tenant.deliveryZones?.map(z => ({
                          value: z.id,
                          label: `${z.name} (Fee: ${formatPrice(z.fee)} · Time: ${z.time} min)`,
                          subtitle: z.name
                        })) || []}
                        placeholder={d.selectZonePlaceholder || 'Search & select your delivery area...'}
                        style={{ width: '100%', marginBottom: '16px' }}
                      />
                    </div>
                  )}
                  
                  <div className="form-group">
                    <label className="form-label">{d.name || 'Name'}</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={d.fullName || 'Full name'}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{d.phone || 'Phone Number'}</label>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <SearchSelect
                        value={countryCode}
                        onChange={setCountryCode}
                        options={PHONE_CODES}
                        style={{ width: '110px', flexShrink: 0 }}
                      />
                      <input 
                        type="tel" 
                        className="form-control" 
                        placeholder={d.phone || 'Phone Number'}
                        value={phoneNum}
                        onChange={(e) => setPhoneNum(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">{d.email || 'Email'}</label>
                    <input 
                      type="email" 
                      className="form-control" 
                      placeholder={d.emailAddress || 'Email Address'}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{d.city || 'City'}</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={d.cityPlaceholder || 'City'}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{d.street || 'Street name'}</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={d.streetPlaceholder || 'Street name'}
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{d.building || 'Building name / no.'}</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={d.buildingPlaceholder || 'Building name or number'}
                      value={building}
                      onChange={(e) => setBuilding(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{d.floor || 'Floor'}</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={d.floorPlaceholder || 'Floor level'}
                      value={floor}
                      onChange={(e) => setFloor(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">{d.instructions || 'Instructions for driver (Optional)'}</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={d.instructionsPlaceholder || 'e.g. Ring the second bell'}
                      value={instructions}
                      onChange={(e) => setInstructions(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {/* ==========================================
                  SCENARIO 2: PICK-UP CHECKOUT VIEW
                  ========================================== */}
              {mode === 'pickup' && (
                <>
                  {/* Local location card with map */}
                  {tenant.address ? (
                    <div style={{ backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', padding: '20px', border: '1px solid var(--border-light)', boxShadow: '0 4px 12px rgba(0,0,0,0.02)', marginBottom: '20px' }}>
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '16px' }}>
                        <span style={{ fontSize: '1.2rem', backgroundColor: 'var(--bg-secondary)', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%' }}>
                          <i className="fa-solid fa-location-dot" style={{ color: 'var(--color-primary)' }}></i>
                        </span>
                        <div>
                          <div style={{ fontWeight: '700', fontSize: '0.88rem' }}>{tenant.address}</div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{d.ourLocation || 'Our Location'}</span>
                        </div>
                      </div>

                      {(tenant.address || (tenant.lat && tenant.lng)) && (
                      <div style={{ width: '100%', height: '250px', borderRadius: '16px', overflow: 'hidden', border: '1px solid var(--border-light)', marginBottom: tenant.googleMapsLink ? '16px' : '0' }}>
                        <iframe 
                          width="100%" 
                          height="100%" 
                          style={{ border: 0 }} 
                          loading="lazy" 
                          allowFullScreen 
                          referrerPolicy="no-referrer-when-downgrade"
                          src={`https://maps.google.com/maps?q=${encodeURIComponent(tenant.address || `${tenant.lat},${tenant.lng}`)}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
                        />
                      </div>
                      )}
                      
                      {sanitizeHref(tenant.googleMapsLink) && (
                        <a 
                          href={sanitizeHref(tenant.googleMapsLink)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ 
                            display: 'flex', 
                            alignItems: 'center', 
                            justifyContent: 'center', 
                            gap: '8px',
                            textDecoration: 'none',
                            color: 'var(--text-main)',
                            fontWeight: '700',
                            fontSize: '0.82rem',
                            backgroundColor: 'var(--bg-secondary)',
                            border: '1px solid var(--border-light)',
                            borderRadius: '12px',
                            padding: '12px',
                            width: '100%',
                            textAlign: 'center'
                          }}
                        >
                          <i className="fa-solid fa-map-location-dot"></i> {d.getDirectionsGmaps || 'Get Directions on Google Maps'}
                        </a>
                      )}
                    </div>
                  ) : (
                    <div style={{ backgroundColor: '#fffbeb', borderLeft: '4px solid #f59e0b', padding: '16px', borderRadius: '0 12px 12px 0', textAlign: 'left', marginBottom: '20px', fontSize: '0.85rem', color: '#b45309', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <i className="fa-solid fa-location-dot" style={{ color: '#d97706' }}></i> {d.pickupAddressNotAvailable || 'Pickup address is not available yet.'}
                    </div>
                  )}

                  <div style={{ backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', padding: '24px', boxShadow: '0 4px 12px rgba(0,0,0,0.02)', border: '1px solid var(--border-light)' }}>
                    <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.15rem', fontWeight: '800', marginBottom: '16px' }}>
                      {d.yourInfo || 'Your Information'}
                    </h3>
                    
                    <div className="form-group">
                      <label className="form-label">{d.name || 'Name'}</label>
                      <input 
                        type="text" 
                        className="form-control" 
                        placeholder={d.fullName || 'Full name'}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">{d.email || 'Email'}</label>
                      <input 
                        type="email" 
                        className="form-control" 
                        placeholder={d.emailAddress || 'Email Address'}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </div>

                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">{d.phone || 'Phone Number'}</label>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <SearchSelect
                          value={countryCode}
                          onChange={setCountryCode}
                          options={PHONE_CODES}
                          style={{ width: '110px', flexShrink: 0 }}
                        />
                        <input 
                          type="tel" 
                          className="form-control" 
                          placeholder={d.phone || 'Phone Number'}
                          value={phoneNum}
                          onChange={(e) => setPhoneNum(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* ==========================================
                  SCENARIO 3: DINE-IN CHECKOUT VIEW
                  ========================================== */}
              {mode === 'dine-in' && (
                <div style={{ backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', padding: '24px', boxShadow: '0 4px 12px rgba(0,0,0,0.02)', border: '1px solid var(--border-light)' }}>
                  <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.15rem', fontWeight: '800', marginBottom: '16px' }}>
                    {d.yourInfo || 'Your Information'}
                  </h3>
 
                  {/* Auto Assigned read only table input */}
                  <div className="form-group">
                    <input 
                      type="text" 
                      className="form-control" 
                      value={`${d.table || 'Table'}: ${tableNo || '...'}`}
                      disabled
                      style={{ backgroundColor: '#f3f4f6', cursor: 'not-allowed', fontWeight: '700', color: 'var(--text-main)' }}
                    />
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">{d.name || 'Name'}</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={d.fullName || 'Full name'}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{d.email || 'Email'}</label>
                    <input 
                      type="email" 
                      className="form-control" 
                      placeholder={d.emailAddress || 'Email Address'}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">{d.phone || 'Phone Number'}</label>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <SearchSelect
                        value={countryCode}
                        onChange={setCountryCode}
                        options={PHONE_CODES}
                        style={{ width: '110px', flexShrink: 0 }}
                      />
                      <input 
                        type="tel" 
                        className="form-control" 
                        placeholder={d.phone || 'Phone Number'}
                        value={phoneNum}
                        onChange={(e) => setPhoneNum(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Fulfillment Standard Delivery/Pickup message */}
              <div style={{ display: 'flex', gap: '16px', alignItems: 'center', backgroundColor: 'var(--dl-surface, #ffffff)', padding: '16px 20px', borderRadius: '20px', border: '1px solid var(--border-light)' }}>
                <span style={{ fontSize: '1.1rem', backgroundColor: 'var(--bg-secondary)', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%' }}>
                  <i className="fa-solid fa-bullseye" style={{ color: 'var(--color-primary)' }}></i>
                </span>
                <div>
                  <div style={{ fontWeight: '700', fontSize: '0.85rem' }}>{d.standard || 'Standard'}</div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {mode === 'delivery'
                      ? (tenant.deliveryMode === 'custom' && selectedZone
                          ? `${d.in || 'In'} ${selectedZone.time} ${d.mins || 'mins'}`
                          : `${d.in || 'In'} ${tenant.waitTimes?.delivery || 30} ${d.mins || 'mins'}`)
                      : `${d.in || 'In'} ${tenant.waitTimes?.pickup || 15} ${d.mins || 'mins'}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Right Column: Checkout Item List Summary & Place Order */}
            <div className="checkout-right" style={{ display: 'flex', flexDirection: 'column', gap: '20px', position: 'sticky', top: '24px' }}>
              
              {/* Checkout Item List Summary */}
              <div style={{ backgroundColor: 'var(--dl-surface, #ffffff)', borderRadius: '24px', padding: '24px', boxShadow: '0 4px 12px rgba(0,0,0,0.02)', border: '1px solid var(--border-light)' }}>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.15rem', fontWeight: '800', marginBottom: '16px', borderBottom: '1px solid var(--border-light)', paddingBottom: '12px' }}>
                  {d.orderSummary || 'Summary'}
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
                  {cart.map(item => (
                    <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', fontSize: '0.85rem' }}>
                      <div>
                        <div style={{ fontWeight: '700' }}>{item.quantity}x {item.name[lang] || item.name.en}</div>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {item.size && `${resolveText(item.size)}`}
                          {item.addons?.length > 0 && `, +${item.addons.map(a => resolveText(a)).join(', ')}`}
                          {item.removedIngredients?.length > 0 && `, (${d.no || 'No'} ${item.removedIngredients.map(r => resolveText(r)).join(', ')})`}
                        </span>
                        {item.notes && (
                          <div style={{ fontSize: '0.7rem', color: '#6b7280', fontStyle: 'italic', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <i className="fa-solid fa-note-sticky" style={{ fontSize: '0.75rem' }}></i> {item.notes}
                          </div>
                        )}
                      </div>
                      <span style={{ fontWeight: '600' }}>{formatPrice(item.totalPrice)}</span>
                    </div>
                  ))}
                </div>

                <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '14px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Promo or coupon code"
                      value={promoInput}
                      onChange={(e) => { setPromoInput(e.target.value.toUpperCase()); setPromoError(''); }}
                      style={{ flex: 1, height: '42px', textTransform: 'uppercase' }}
                    />
                    {appliedPromo ? (
                      <button
                        type="button"
                        onClick={() => { setAppliedPromo(null); setPromoInput(''); setPromoError(''); }}
                        style={{ height: '42px', padding: '0 14px', borderRadius: '12px', border: '1px solid var(--dl-border, #DADAD7)', background: 'transparent', color: 'var(--dl-ink, #14110F)', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApplyPromo}
                        disabled={promoLoading || !promoInput.trim()}
                        className="primary-btn"
                        style={{ height: '42px', padding: '0 16px', borderRadius: '12px', border: 'none', fontWeight: 700, fontSize: '0.8rem', cursor: promoLoading || !promoInput.trim() ? 'not-allowed' : 'pointer', opacity: promoLoading || !promoInput.trim() ? 0.6 : 1 }}
                      >
                        {promoLoading ? '...' : 'Apply'}
                      </button>
                    )}
                  </div>
                  {promoError && <div style={{ color: '#ef4444', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600 }}>{promoError}</div>}
                  {appliedPromo && (
                    <div style={{ color: '#16a34a', fontSize: '0.75rem', marginTop: '6px', fontWeight: 600 }}>
                      Code {appliedPromo.code} applied ({appliedPromo.title})
                    </div>
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
                    <span>{d.subtotal || 'Subtotal'}</span>
                    <span>{formatPrice(subtotal)}</span>
                  </div>
                  {discountAmount > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: '#16a34a', fontWeight: 600, marginBottom: '8px' }}>
                      <span>Discount ({appliedPromo?.code})</span>
                      <span>-{formatPrice(discountAmount)}</span>
                    </div>
                  )}
                  {mode === 'delivery' && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
                      <span>{d.deliveryFee || 'Delivery Fee'}</span>
                      <span>{appliedPromo?.freeDelivery ? 'Free' : formatPrice(deliveryFee)}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-heading)', fontSize: '1.25rem', fontWeight: '800', borderTop: '1px dashed var(--border-light)', marginTop: '12px', paddingTop: '12px' }}>
                    <span>{d.total || 'Total'}</span>
                    <span>{formatPrice(total)}</span>
                  </div>
                </div>
              </div>

              {/* Place Order CTA Button */}
              <button
                type="submit"
                disabled={submitting || isClosed}
                className="checkout-btn"
                style={{
                  backgroundColor: (submitting || isClosed) ? 'var(--text-muted)' : 'var(--text-main)',
                  height: '52px',
                  fontSize: '0.9rem',
                  fontWeight: '800',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 24px',
                  borderRadius: '16px',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 10px 20px rgba(0,0,0,0.05)',
                  width: '100%',
                  border: 'none',
                  color: '#ffffff',
                  cursor: (submitting || isClosed) ? 'not-allowed' : 'pointer'
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {isClosed ? (
                    <>
                      <i className="fa-solid fa-lock"></i> {d.shopClosed || 'Shop is Closed'}
                    </>
                  ) : mode === 'delivery' ? (
                    <>
                      <i className="fa-solid fa-motorcycle"></i> {d.placeOrder || 'Place Order'}
                    </>
                  ) : mode === 'pickup' ? (
                    <>
                      <i className="fa-solid fa-bag-shopping"></i> {d.placeOrder || 'Place Order'}
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-utensils"></i> {d.placeOrder || 'Place Order'}
                    </>
                  )}
                </span>
                <span>{formatPrice(total)}</span>
              </button>
            </div>

          </div>
        </form>
      </div>
    </div>
  );
}
