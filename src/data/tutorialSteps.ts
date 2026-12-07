import type { TrainingEventName } from '../lib/trainingEvents';
import type { Role, Screen } from '../types';

export interface TutorialStep {
  id: string;
  taskNumber: number;
  screen: Screen;
  target: string;
  roles: Role[];
  interactionType: 'explain' | 'action';
  waitForEvent?: TrainingEventName;
  autoAdvanceOnEvent?: boolean;
  dockCorner?: boolean;
  titleEn: string;
  titleTa: string;
  bodyEn: string;
  bodyTa: string;
  waitingEn?: string;
  waitingTa?: string;
  doneEn?: string;
  doneTa?: string;
}

const ALL_TRAINING_STEPS: TutorialStep[] = [
  // TASK 1: Dashboard
  {
    id: 'dashboard-overview',
    taskNumber: 1,
    screen: 'home',
    target: 'dashboard-kpis',
    roles: ['owner', 'manager'],
    interactionType: 'explain',
    titleEn: 'Task 1: Understand Your Live Dashboard',
    titleTa: 'பணி 1: தினசரி முகப்புப் பலகை',
    bodyEn:
      'Welcome to Thivi Water Training Shop! These cards track today’s sales, collections, estimated gross profit, and 19 L can circulation. Everything you do next updates these numbers live in an isolated training workspace.',
    bodyTa:
      'திவி குடிநீர் பயிற்சி கடைக்கு நல்வரவு! இங்கே இன்றைய விற்பனை, வசூல், லாபம் மற்றும் 19 L கேன் நிலவரம் தானாகப் புதுப்பிக்கப்படும். உங்கள் உண்மையான கடை தரவு பாதிக்கப்படாது.',
  },
  {
    id: 'dashboard-cashier',
    taskNumber: 1,
    screen: 'home',
    target: 'dashboard-kpis',
    roles: ['employee'],
    interactionType: 'explain',
    titleEn: 'Task 1: Your Cashier Dashboard',
    titleTa: 'பணி 1: காசாளர் முகப்புப் பலகை',
    bodyEn:
      'Welcome to Thivi Water Training Shop! Here you can see your daily sales and collections summary before creating bills or collecting customer payments.',
    bodyTa:
      'திவி குடிநீர் பயிற்சி கடைக்கு நல்வரவு! இங்கே உங்கள் இன்றைய விற்பனை மற்றும் வசூல் சுருக்கத்தைப் பார்க்கலாம்.',
  },

  // TASK 2: Create First Product (Owner & Manager)
  {
    id: 'stock-open-add-product',
    taskNumber: 2,
    screen: 'stock',
    target: 'stock-add-product-btn',
    roles: ['owner', 'manager'],
    interactionType: 'action',
    waitForEvent: 'modal:add-product:opened',
    autoAdvanceOnEvent: true,
    titleEn: 'Task 2: Create Your First Product',
    titleTa: 'பணி 2: முதல் பொருளை உருவாக்குக',
    bodyEn:
      'Every business starts by setting up its products. Click the highlighted "Add New Product" button to open the real product form.',
    bodyTa:
      'ஒவ்வொரு வணிகமும் பொருட்களை அமைப்பதிலிருந்து தொடங்குகிறது. ஒளிரும் "புதிய பொருள் சேர்க்க" பொத்தானை அழுத்தவும்.',
    waitingEn: 'Waiting for you to click "Add New Product"...',
    waitingTa: '"புதிய பொருள் சேர்க்க" பொத்தானை அழுத்தவும்...',
    doneEn: 'Product form opened!',
    doneTa: 'பொருள் படிவம் திறக்கப்பட்டது!',
  },
  {
    id: 'stock-submit-product',
    taskNumber: 2,
    screen: 'stock',
    target: 'add-product-form',
    roles: ['owner', 'manager'],
    interactionType: 'action',
    waitForEvent: 'product:created',
    dockCorner: true,
    titleEn: 'Task 2: Fill & Save Your Product',
    titleTa: 'பணி 2: பொருள் விவரங்களை சேமிக்கவும்',
    bodyEn:
      'Enter Product Name (e.g. "19 L Water Can"), Selling Price (e.g. 350), Default Buying Cost (e.g. 150), and Opening Stock (e.g. 10), then click Save Product.',
    bodyTa:
      'பொருள் பெயர் (எ.கா. "19 L Water Can"), விற்பனை விலை (350), அடக்க விலை (150) மற்றும் ஆரம்ப இருப்பு (10) உள்ளிட்டு சேமிக்கவும்.',
    waitingEn: 'Fill the form and save the product to continue...',
    waitingTa: 'படிவத்தை நிரப்பி பொருளைச் சேமிக்கவும்...',
    doneEn: 'Great! Your product is saved and visible in Stock.',
    doneTa: 'அருமை! உங்கள் பொருள் சேமிக்கப்பட்டது.',
  },

  // TASK 3: Receive Stock (Owner & Manager)
  {
    id: 'stock-receive-batch',
    taskNumber: 3,
    screen: 'stock',
    target: 'stock-receive-panel',
    roles: ['owner', 'manager'],
    interactionType: 'action',
    waitForEvent: 'stock:received',
    dockCorner: true,
    titleEn: 'Task 3: Receive New Stock (FIFO Batch)',
    titleTa: 'பணி 3: புதிய சரக்கு வரவு சேர்க்கவும்',
    bodyEn:
      'Select your product card, enter a Quantity (e.g. 20) and Buying Cost (e.g. 150) in the Receive Stock panel on the right, and submit to add a FIFO batch.',
    bodyTa:
      'உங்கள் பொருளைத் தேர்ந்தெடுத்து, வலதுபுறம் உள்ள சரக்கு வரவு பகுதியில் எண்ணிக்கை (எ.கா. 20) மற்றும் அடக்க விலை உள்ளிட்டு சேர்க்கவும்.',
    waitingEn: 'Submit a stock receipt to see your inventory increase...',
    waitingTa: 'சரக்கு வரவைச் சமர்ப்பித்து இருப்பு உயர்வதைப் பார்க்கவும்...',
    doneEn: 'Stock received! FIFO batch recorded and stock balance updated.',
    doneTa: 'சரக்கு வரவு சேமிக்கப்பட்டது! இருப்பு புதுப்பிக்கப்பட்டது.',
  },

  // TASK 4: Add Customer (All Roles)
  {
    id: 'customers-open-add',
    taskNumber: 4,
    screen: 'customers',
    target: 'customers-add-btn',
    roles: ['owner', 'manager', 'employee'],
    interactionType: 'action',
    waitForEvent: 'modal:add-customer:opened',
    autoAdvanceOnEvent: true,
    titleEn: 'Task 4: Add a Wholesale Customer',
    titleTa: 'பணி 4: வாடிக்கையாளர் சேர்க்கவும்',
    bodyEn:
      'Now let’s add a customer who buys water from your shop. Click the highlighted "+ Add Customer" button.',
    bodyTa:
      'உங்கள் கடையில் தண்ணீர் வாங்கும் வாடிக்கையாளரைச் சேர்ப்போம். ஒளிரும் "+ புதிய வாடிக்கையாளர்" பொத்தானை அழுத்தவும்.',
    waitingEn: 'Waiting for you to click "+ Add Customer"...',
    waitingTa: '"+ புதிய வாடிக்கையாளர்" பொத்தானை அழுத்தவும்...',
    doneEn: 'Customer form opened!',
    doneTa: 'வாடிக்கையாளர் படிவம் திறக்கப்பட்டது!',
  },
  {
    id: 'customers-submit',
    taskNumber: 4,
    screen: 'customers',
    target: 'add-customer-form',
    roles: ['owner', 'manager', 'employee'],
    interactionType: 'action',
    waitForEvent: 'customer:created',
    dockCorner: true,
    titleEn: 'Task 4: Enter Customer Details & Save',
    titleTa: 'பணி 4: வாடிக்கையாளர் விவரம் சேமிக்கவும்',
    bodyEn:
      'Enter Customer Name (e.g. "Tutorial Customer"), Phone (e.g. 0771234567), and optional Credit Limit (e.g. 5000), then save.',
    bodyTa:
      'வாடிக்கையாளர் பெயர் (எ.கா. "Tutorial Customer"), தொலைபேசி மற்றும் கடன் வரம்பு (5000) உள்ளிட்டு சேமிக்கவும்.',
    waitingEn: 'Save the customer form to continue...',
    waitingTa: 'வாடிக்கையாளரைச் சேமித்து தொடரவும்...',
    doneEn: 'Excellent! Your tutorial customer is ready for billing.',
    doneTa: 'அருமை! வாடிக்கையாளர் சேர்க்கப்பட்டார்.',
  },

  // TASK 5: Create Invoice (All Roles)
  {
    id: 'sale-pick-customer',
    taskNumber: 5,
    screen: 'sale',
    target: 'sale-walkin-btn',
    roles: ['owner', 'manager', 'employee'],
    interactionType: 'action',
    waitForEvent: 'sale:customer-selected',
    autoAdvanceOnEvent: true,
    dockCorner: true,
    titleEn: 'Task 5: Start a Sale — Select Customer',
    titleTa: 'பணி 5: பில் தொடக்கம் — வாடிக்கையாளர் தேர்வு',
    bodyEn:
      'Select the customer you just created from the customer list (or click Walk-in for an instant cash sale).',
    bodyTa:
      'நீங்கள் உருவாக்கிய வாடிக்கையாளரைத் தேர்ந்தெடுக்கவும் (அல்லது உடனடி ரொக்க விற்பனைக்கு Walk-in அழுத்தவும்).',
    waitingEn: 'Select a customer to move to products...',
    waitingTa: 'தொடர ஒரு வாடிக்கையாளரைத் தேர்ந்தெடுக்கவும்...',
    doneEn: 'Customer selected!',
    doneTa: 'வாடிக்கையாளர் தேர்ந்தெடுக்கப்பட்டார்!',
  },
  {
    id: 'sale-add-product',
    taskNumber: 5,
    screen: 'sale',
    target: 'sale-products',
    roles: ['owner', 'manager', 'employee'],
    interactionType: 'action',
    waitForEvent: 'sale:item-added',
    autoAdvanceOnEvent: true,
    dockCorner: true,
    titleEn: 'Task 5: Add Product to Bill',
    titleTa: 'பணி 5: பில்லில் பொருளைச் சேர்க்கவும்',
    bodyEn:
      'Tap a product card (such as your 19 L Water Can) to add quantity to the bill.',
    bodyTa:
      'பில்லில் சேர்க்க ஒரு குடிநீர் பொருள் அட்டையைத் தொடவும்.',
    waitingEn: 'Tap a product card to add it to the cart...',
    waitingTa: 'பொருள் அட்டையைத் தொடவும்...',
    doneEn: 'Item added to bill!',
    doneTa: 'பொருள் பில்லில் சேர்க்கப்பட்டது!',
  },
  {
    id: 'sale-submit-invoice',
    taskNumber: 5,
    screen: 'sale',
    target: 'sale-proceed-pay-btn',
    roles: ['owner', 'manager', 'employee'],
    interactionType: 'action',
    waitForEvent: 'invoice:created',
    dockCorner: true,
    titleEn: 'Task 5: Pay & Save Invoice',
    titleTa: 'பணி 5: பணம் செலுத்தி பில் சேமிக்கவும்',
    bodyEn:
      'Click "Proceed to Pay & Save", choose Cash or Credit (leaving a small balance lets you practice recording a payment next!), and confirm the bill.',
    bodyTa:
      '"Pay & Save" அழுத்தி, ரொக்கம் அல்லது கடன் தேர்ந்தெடுத்து பில்லை உறுதிசெய்யவும்.',
    waitingEn: 'Complete & save the invoice to continue...',
    waitingTa: 'பில்லைச் சேமித்து தொடரவும்...',
    doneEn: 'Invoice saved! Stock and customer balance updated automatically.',
    doneTa: 'பில் சேமிக்கப்பட்டது! சரக்கு மற்றும் கடன் இருப்பு புதுப்பிக்கப்பட்டது.',
  },

  // TASK 6: Record a Payment (All Roles)
  {
    id: 'payments-record',
    taskNumber: 6,
    screen: 'payments',
    target: 'payments-workspace',
    roles: ['owner', 'manager', 'employee'],
    interactionType: 'action',
    waitForEvent: 'payment:recorded',
    dockCorner: true,
    titleEn: 'Task 6: Record a Customer Payment',
    titleTa: 'பணி 6: வாடிக்கையாளர் வசூல் பதிவு',
    bodyEn:
      'Select your tutorial customer, enter a payment amount (e.g. 100), choose Cash or Bank Transfer, and submit to record the collection.',
    bodyTa:
      'உங்கள் வாடிக்கையாளரைத் தேர்ந்தெடுத்து, பணம் (எ.கா. 100) மற்றும் ரொக்கம்/வங்கி முறையை உள்ளிட்டு வசூலைப் பதிவு செய்யவும்.',
    waitingEn: 'Record a payment to see the balance update...',
    waitingTa: 'பணம் வசூலைச் சமர்ப்பித்து தொடரவும்...',
    doneEn: 'Payment recorded! Customer balance updated.',
    doneTa: 'வசூல் சேமிக்கப்பட்டது! கடன் நிலுவை புதுப்பிக்கப்பட்டது.',
  },

  // TASK 7: Explore Reports (Owner & Manager)
  {
    id: 'reports-explore',
    taskNumber: 7,
    screen: 'reports',
    target: 'reports-workspace',
    roles: ['owner', 'manager'],
    interactionType: 'explain',
    dockCorner: true,
    titleEn: 'Task 7: Review Live Reports',
    titleTa: 'பணி 7: அறிக்கைகளைப் பார்க்கவும்',
    bodyEn:
      'See how your tutorial sale, collection, and profit appear immediately in Reports. You can also export CSVs for Excel. Click Finish to clean up the training workspace.',
    bodyTa:
      'நீங்கள் செய்த பயிற்சி விற்பனை, வசூல் மற்றும் லாபம் இங்கே உடனடியாகத் தெரியும். பயிற்சியை முடிக்க Finish அழுத்தவும்.',
  },

  // TASK 5 (Cashier final): PIN & Auto-lock
  {
    id: 'settings-cashier',
    taskNumber: 5,
    screen: 'settings',
    target: 'settings-security-section',
    roles: ['employee'],
    interactionType: 'explain',
    dockCorner: true,
    titleEn: 'Task 5: Your PIN & Terminal Lock',
    titleTa: 'பணி 5: உங்கள் PIN & திரைப் பூட்டு',
    bodyEn:
      'You can change your personal PIN here anytime, lock the screen when stepping away, or click "Replay My Walkthrough" whenever you need a refresher.',
    bodyTa:
      'உங்கள் தனிப்பட்ட PIN-ஐ எப்போது வேண்டுமானாலும் மாற்றலாம் அல்லது பயிற்சியை மீண்டும் பார்க்கலாம்.',
  },
];

export function getTutorialStepsForRole(role: Role): TutorialStep[] {
  return ALL_TRAINING_STEPS.filter((step) => step.roles.includes(role));
}
