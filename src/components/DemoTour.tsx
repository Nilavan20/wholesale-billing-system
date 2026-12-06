import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';

/** How a step finishes: clicking the highlighted item, a successful save, or only the Next button. */
type Step = { target?: string; on?: 'click' | string; en: string; ta: string };

const STEPS: Step[] = [
  { en: 'Welcome to the demo shop. Follow the arrow to receive stock, add a customer and make a bill. Nothing here is real.', ta: 'மாதிரி கடைக்கு வரவேற்கிறோம். சரக்கு பெறுதல், வாடிக்கையாளர் சேர்த்தல், பில் போடுதல் ஆகியவற்றை அம்புக்குறியைப் பின்தொடர்ந்து பழகுங்கள்.' },
  { target: 'nav-stock', on: 'click', en: 'Supply arrived? Open Stock.', ta: 'சரக்கு வந்ததா? Stock பக்கத்தைத் திறக்கவும்.' },
  { target: 'stock-product', on: 'click', en: 'Click the product you received.', ta: 'வந்த பொருளை அழுத்தவும்.' },
  { target: 'stock-qty', en: 'Type how many arrived (for example 10), then press Next here.', ta: 'எத்தனை வந்தது என்று உள்ளிட்டு (எ.கா. 10), Next அழுத்தவும்.' },
  { target: 'stock-add', on: 'demo-stock-added', en: 'Press ADD STOCK.', ta: 'ADD STOCK அழுத்தவும்.' },
  { target: 'nav-customers', on: 'click', en: 'Stock is added. Now open Customers.', ta: 'சரக்கு சேர்ந்தது. இப்போது Customers திறக்கவும்.' },
  { target: 'cust-add', on: 'click', en: 'Click here to add a new customer.', ta: 'புதிய வாடிக்கையாளரைச் சேர்க்க இங்கே அழுத்தவும்.' },
  { target: 'cust-form', on: 'demo-customer-added', en: 'Mark Wholesale or Retail, type the name, 10-digit phone and address, then Save Customer.', ta: 'Wholesale அல்லது Retail தேர்ந்தெடுத்து, பெயர், 10 இலக்க தொலைபேசி, முகவரி உள்ளிட்டு சேமிக்கவும்.' },
  { target: 'nav-sale', on: 'click', en: 'Customer saved. Open New Bill.', ta: 'வாடிக்கையாளர் சேமிக்கப்பட்டார். புதிய பில் திறக்கவும்.' },
  { target: 'sale-customers', on: 'click', en: 'Choose your customer from this list.', ta: 'பட்டியலில் உங்கள் வாடிக்கையாளரைத் தேர்ந்தெடுக்கவும்.' },
  { target: 'sale-to-items', on: 'click', en: 'Press Start adding items.', ta: 'சரக்கு சேர்க்க தொடங்கவும்.' },
  { target: 'sale-products', en: 'Click the products being bought to set the quantity, then press Next here.', ta: 'வாங்கும் பொருட்களை அழுத்தி எண்ணிக்கை சேர்த்து, Next அழுத்தவும்.' },
  { target: 'sale-to-pay', on: 'click', en: 'Go to payment.', ta: 'பணம் செலுத்தும் பகுதிக்குச் செல்லவும்.' },
  { target: 'sale-discount', en: 'Each item has its own discount box. Change it if needed, check the payment, then press Next here.', ta: 'ஒவ்வொரு பொருளுக்கும் தள்ளுபடி பெட்டி உண்டு. சரிபார்த்து Next அழுத்தவும்.' },
  { target: 'sale-save', on: 'demo-bill-saved', en: 'Press Save Bill to finish the transaction.', ta: 'பில்லைச் சேமித்து பரிவர்த்தனையை முடிக்கவும்.' },
  { en: 'Well done! You received stock, added a customer and finished a bill.', ta: 'அருமை! சரக்கு, வாடிக்கையாளர், பில் அனைத்தையும் செய்து முடித்தீர்கள்.' },
];

const findTarget = (name?: string) =>
  name ? document.querySelector<HTMLElement>(`[data-tour="${name}"]`) : null;

export function DemoTour() {
  const { lang } = useApp();
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(true);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;
  const say = (en: string, ta: string) => (lang === 'ta' ? ta : en);

  useEffect(() => {
    if (!open) return;
    const advance = () => setIndex((i) => (i === index ? i + 1 : i));
    let scrolled = false;
    const follow = () => {
      const el = findTarget(step.target);
      if (el && !scrolled) {
        el.scrollIntoView({ block: 'nearest' });
        scrolled = true;
      }
      setRect(el ? el.getBoundingClientRect() : null);
    };
    follow();
    const timer = window.setInterval(follow, 200);
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element).closest(`[data-tour="${step.target}"]`)) window.setTimeout(advance, 0);
    };
    if (step.on === 'click') document.addEventListener('click', onClick, true);
    else if (step.on) window.addEventListener(step.on, advance);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('click', onClick, true);
      if (step.on) window.removeEventListener(step.on, advance);
    };
  }, [index, open, step]);

  const button: React.CSSProperties = {
    padding: '6px 12px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF',
    color: '#0F172A', fontWeight: 800, fontSize: 13, cursor: 'pointer',
  };

  if (!open) {
    return (
      <button type="button" onClick={() => { setIndex(0); setOpen(true); }}
        style={{ ...button, position: 'fixed', right: 12, bottom: 12, zIndex: 20000 }}>
        ❓ {say('Demo guide', 'வழிகாட்டி')}
      </button>
    );
  }

  // Keep the instruction card away from the highlighted item.
  const cardOnLeft = rect !== null && rect.left + rect.width / 2 > window.innerWidth / 2;
  const arrowBelow = rect !== null && rect.top < 60;

  return (
    <>
      {rect && (
        <>
          <div aria-hidden="true" style={{
            position: 'fixed', pointerEvents: 'none', zIndex: 20000, borderRadius: 10,
            top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8,
            border: '3px solid #F59E0B', boxShadow: '0 0 0 4px rgba(245, 158, 11, 0.3)',
          }} />
          <div aria-hidden="true" style={{
            position: 'fixed', pointerEvents: 'none', zIndex: 20001, fontSize: 40, lineHeight: '44px',
            color: '#D97706', fontWeight: 900, textShadow: '0 0 4px #FFFFFF',
            top: arrowBelow ? rect.bottom + 4 : rect.top - 48,
            left: rect.left + Math.min(rect.width / 2, 120) - 14,
            animation: 'demo-bounce 0.8s ease-in-out infinite alternate',
          }}>
            {arrowBelow ? '⬆' : '⬇'}
          </div>
        </>
      )}
      <style>{'@keyframes demo-bounce { to { transform: translateY(8px); } }'}</style>
      <div role="status" style={{
        position: 'fixed', bottom: 12, zIndex: 20002, width: 300, maxWidth: 'calc(100vw - 24px)',
        ...(cardOnLeft ? { left: 12 } : { right: 12 }),
        background: '#FFFBEB', border: '2px solid #F59E0B', borderRadius: 12, padding: 14,
        boxShadow: '0 10px 25px rgba(0,0,0,0.18)', color: '#0F172A',
      }}>
        <small style={{ fontWeight: 800, color: '#92400E' }}>
          {say('Demo guide', 'வழிகாட்டி')} {index + 1} / {STEPS.length}
        </small>
        <p style={{ margin: '6px 0 10px', fontSize: 14, fontWeight: 700 }}>{say(step.en, step.ta)}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" style={{ ...button, marginRight: 'auto' }} onClick={() => setOpen(false)}>
            {say('Close', 'மூடு')}
          </button>
          {index > 0 && (
            <button type="button" style={button} onClick={() => setIndex(index - 1)}>
              {say('Back', 'பின்')}
            </button>
          )}
          <button type="button" style={{ ...button, background: '#F59E0B', borderColor: '#F59E0B' }}
            onClick={() => (last ? setOpen(false) : setIndex(index + 1))}>
            {last ? say('Finish', 'முடி') : say('Next', 'அடுத்து')}
          </button>
        </div>
      </div>
    </>
  );
}
