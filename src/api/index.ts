import axios from 'axios';

const envApiUrl = ((import.meta as any).env.VITE_API_URL as string | undefined)?.replace(/\/$/, '');
const isDev = (import.meta as any).env.DEV;

// Prioritize the environment variable, fallback to default Render URL for production
const API_BASE_URL = isDev
  ? '/api'
  : `${envApiUrl || 'https://agrismart-active.onrender.com'}/api`;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000, // Increased timeout for ML processing
});

// Add a request interceptor to inject the JWT token if available
api.interceptors.request.use(
  (config) => {
    if (config.headers) {
      const hasAuth = Boolean(
        config.headers.Authorization ||
        (config.headers as any).authorization ||
        (typeof (config.headers as any).get === 'function' && (config.headers as any).get('Authorization'))
      );
      if (hasAuth) {
        return config;
      }
    }

    const isAdminRoute = typeof window !== 'undefined' && (window.location.hash.includes('/admin') || window.location.pathname.includes('/admin'));
    const isDriverRoute = typeof window !== 'undefined' && (window.location.hash.includes('/driver') || window.location.pathname.includes('/driver'));
    const isFarmerRoute = typeof window !== 'undefined' && (window.location.hash.includes('/farmer') || window.location.pathname.includes('/farmer'));
    const token =
      (isAdminRoute ? sessionStorage.getItem('agrismart_admin_token') : null) ||
      (isDriverRoute ? sessionStorage.getItem('agrismart_driver_token') : null) ||
      sessionStorage.getItem('token') ||
      (isFarmerRoute
        ? localStorage.getItem('persist_farmer_token') || localStorage.getItem('persist_consumer_token')
        : localStorage.getItem('persist_consumer_token') || localStorage.getItem('persist_farmer_token')) ||
      localStorage.getItem('token');
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Automatic Retry Logic for transient errors
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    if (!config || !config.retryCount) {
      config.retryCount = 0;
    }
    
    config.retryCount += 1;
    
    // Only retry network errors, timeouts, or 500 errors, up to 3 times
    const shouldRetry = config.retryCount <= 3 && (!error.response || error.response.status >= 500);
    
    if (shouldRetry) {
      const delay = Math.min(1000 * Math.pow(2, config.retryCount - 1), 10000); 
      console.warn(`[API Retry] Attempt ${config.retryCount} after ${delay}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      return api(config);
    }
    
    return Promise.reject(error);
  }
);

export default api;
