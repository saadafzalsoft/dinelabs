import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
      fontFamily: "var(--dl-display, 'Instrument Sans', system-ui, sans-serif)",
      background: '#faf9f7',
      color: '#14110f',
      textAlign: 'center',
    }}>
      <div style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#78716c', marginBottom: '10px' }}>
        404
      </div>
      <h1 style={{ fontSize: '32px', fontWeight: 600, letterSpacing: '-0.02em', margin: '0 0 10px' }}>
        Page not found
      </h1>
      <p style={{ fontSize: '15px', color: '#57534e', maxWidth: '400px', lineHeight: 1.5, margin: '0 0 24px' }}>
        The page or storefront you are looking for could not be found.
      </p>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Link
          href="/"
          style={{
            height: '44px',
            padding: '0 20px',
            borderRadius: '999px',
            background: '#14110f',
            color: '#fff',
            fontSize: '14px',
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            textDecoration: 'none',
          }}
        >
          Return home
        </Link>
        <Link
          href="/manager"
          style={{
            height: '44px',
            padding: '0 20px',
            borderRadius: '999px',
            border: '1px solid #d6d3d1',
            background: '#fff',
            color: '#14110f',
            fontSize: '14px',
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            textDecoration: 'none',
          }}
        >
          Manager portal
        </Link>
      </div>
    </div>
  );
}
