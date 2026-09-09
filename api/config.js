export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Return Firebase config strictly from Vercel Environment Variables
  const firebaseConfig = {
    apiKey: process.env.FIREBASE_API_KEY,
    authDomain: process.env.FIREBASE_AUTH_DOMAIN,
    projectId: process.env.FIREBASE_PROJECT_ID,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.FIREBASE_APP_ID,
    measurementId: process.env.FIREBASE_MEASUREMENT_ID,
    orderServiceEnabled: process.env.PHARMACY_ORDER_SERVICE_ENABLED === 'true',
    functionsRegion: process.env.PHARMACY_FUNCTIONS_REGION || 'europe-west1',
    appCheckSiteKey: process.env.FIREBASE_APP_CHECK_SITE_KEY || ''
  };

  return res.status(200).json(firebaseConfig);
}
