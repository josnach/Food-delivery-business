import { FormEvent, useState } from 'react';
import { ArrowRight, CheckCircle2, LoaderCircle } from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

type FormState = {
  type: 'CORPORATE' | 'SOCIAL_EVENT' | 'CUSTOM_BULK';
  contactName: string;
  organisation: string;
  email: string;
  phone: string;
  eventName: string;
  eventDate: string;
  guestCount: string;
  venueAddress: string;
  requirements: string;
};

const initialState: FormState = {
  type: 'CORPORATE', contactName: '', organisation: '', email: '', phone: '',
  eventName: '', eventDate: '', guestCount: '', venueAddress: '', requirements: '',
};

export function CateringEnquiryForm() {
  const [form, setForm] = useState<FormState>(initialState);
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setReference('');
    try {
      const response = await fetch(`${API_URL}/catering/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          eventDate: form.eventDate ? new Date(`${form.eventDate}T12:00:00`).toISOString() : null,
          guestCount: form.guestCount ? Number(form.guestCount) : null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message ?? 'We could not submit your enquiry. Please try again.');
      setReference(result.data.reference);
      setForm(initialState);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section enquiry-section" id="catering-enquiry">
      <div className="enquiry-intro">
        <span className="eyebrow">LET'S PLAN SOMETHING DELICIOUS</span>
        <h2>Tell us about<br /><em>your occasion.</em></h2>
        <p>Share a few details about your corporate meal service, social event or bulk food requirement. Our team will review your request and get in touch with the next steps.</p>
        <div className="enquiry-points"><span>Corporate feeding</span><span>Social events</span><span>Bulk soup & food orders</span></div>
      </div>
      <form className="enquiry-form" onSubmit={submit}>
        {reference ? (
          <div className="form-success"><CheckCircle2 size={34} /><h3>Enquiry received</h3><p>Thank you for contacting VEE'S TASTE. Your reference is <b>{reference}</b>. Our team will be in touch.</p><button type="button" className="button button-dark" onClick={() => setReference('')}>Submit another enquiry</button></div>
        ) : <>
          <div className="form-heading"><span> CATERING & BULK ORDERS </span><h3>Request a consultation</h3></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <label>What do you need?
            <select value={form.type} onChange={(e) => update('type', e.target.value as FormState['type'])}>
              <option value="CORPORATE">Corporate catering</option><option value="SOCIAL_EVENT">Social event catering</option><option value="CUSTOM_BULK">Bulk food / soup order</option>
            </select>
          </label>
          <div className="form-two"><label>Your name<input required value={form.contactName} onChange={(e) => update('contactName', e.target.value)} placeholder="Full name" /></label><label>Phone number<input required value={form.phone} onChange={(e) => update('phone', e.target.value)} placeholder="e.g. 080..." /></label></div>
          <div className="form-two"><label>Email address<input required type="email" value={form.email} onChange={(e) => update('email', e.target.value)} placeholder="you@example.com" /></label><label>Organisation <small>(if applicable)</small><input value={form.organisation} onChange={(e) => update('organisation', e.target.value)} placeholder="Company or organisation" /></label></div>
          <div className="form-two"><label>Event / order name<input value={form.eventName} onChange={(e) => update('eventName', e.target.value)} placeholder="e.g. Annual staff meeting" /></label><label>Preferred date<input type="date" value={form.eventDate} onChange={(e) => update('eventDate', e.target.value)} /></label></div>
          <div className="form-two"><label>Estimated guests / quantity<input type="number" min="1" value={form.guestCount} onChange={(e) => update('guestCount', e.target.value)} placeholder="Number of people or units" /></label><label>Venue / delivery location<input value={form.venueAddress} onChange={(e) => update('venueAddress', e.target.value)} placeholder="Area, Abuja" /></label></div>
          <label>Tell us what you have in mind<textarea required minLength={10} rows={4} value={form.requirements} onChange={(e) => update('requirements', e.target.value)} placeholder="Menu preferences, soup litres, meal frequency, service style, budget or any other details..." /></label>
          <button className="button button-gold enquiry-submit" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : null} {busy ? 'Sending enquiry...' : 'Send enquiry'} {!busy && <ArrowRight size={17} />}</button>
          <p className="form-privacy">Submitting this form allows VEE'S TASTE to contact you about this request.</p>
        </>}
      </form>
    </section>
  );
}
