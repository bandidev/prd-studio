// Opsi tech stack & preferensi — disamakan dengan pilihan di situs BikinPakeAI.
export const FRONTEND_OPTIONS = [
  { value: 'ai-pilih', label: 'Biarkan AI pilih' },
  { value: 'nextjs', label: 'Next.js' },
  { value: 'react', label: 'React (Vite)' },
  { value: 'tanstack-start', label: 'TanStack Start' },
  { value: 'remix', label: 'React Router 7 / Remix' },
  { value: 'astro', label: 'Astro' },
  { value: 'vue', label: 'Vue.js' },
  { value: 'nuxt', label: 'Nuxt' },
  { value: 'svelte', label: 'Svelte' },
  { value: 'sveltekit', label: 'SvelteKit' },
  { value: 'solid', label: 'Solid / SolidStart' },
  { value: 'qwik', label: 'Qwik' },
  { value: 'angular', label: 'Angular' },
  { value: 'htmx', label: 'HTMX + Server-rendered' },
  { value: 'flutter', label: 'Flutter' },
  { value: 'react-native', label: 'React Native' },
  { value: 'expo', label: 'Expo (React Native)' },
  { value: 'swiftui', label: 'SwiftUI (iOS native)' },
  { value: 'jetpack-compose', label: 'Jetpack Compose (Android native)' },
  { value: 'tauri', label: 'Tauri (desktop)' },
  { value: 'electron', label: 'Electron (desktop)' },
];

export const BACKEND_OPTIONS = [
  { value: 'ai-pilih', label: 'Biarkan AI pilih' },
  { value: 'nodejs', label: 'Node.js (Express/Fastify)' },
  { value: 'nestjs', label: 'NestJS' },
  { value: 'hono', label: 'Hono' },
  { value: 'elysia', label: 'Elysia (Bun)' },
  { value: 'bun', label: 'Bun runtime' },
  { value: 'deno', label: 'Deno' },
  { value: 'python', label: 'Python (FastAPI/Django)' },
  { value: 'go', label: 'Go (Fiber/Echo)' },
  { value: 'rust', label: 'Rust (Axum/Actix)' },
  { value: 'laravel', label: 'Laravel (PHP)' },
  { value: 'ruby', label: 'Ruby on Rails' },
  { value: 'spring-boot', label: 'Java (Spring Boot)' },
  { value: 'dotnet', label: '.NET (ASP.NET Core)' },
  { value: 'cloudflare-workers', label: 'Cloudflare Workers' },
  { value: 'edge-functions', label: 'Edge Functions (Vercel/Netlify)' },
  { value: 'convex', label: 'Convex (BaaS)' },
  { value: 'supabase', label: 'Supabase (BaaS)' },
  { value: 'firebase', label: 'Firebase (BaaS)' },
  { value: 'appwrite', label: 'Appwrite (BaaS)' },
  { value: 'pocketbase', label: 'Pocketbase (BaaS)' },
];

export const DATABASE_OPTIONS = [
  { value: 'ai-pilih', label: 'Biarkan AI pilih' },
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'neon', label: 'Neon (serverless Postgres)' },
  { value: 'supabase', label: 'Supabase (Postgres)' },
  { value: 'prisma-postgres', label: 'Prisma Postgres' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'planetscale', label: 'PlanetScale (MySQL)' },
  { value: 'sqlite', label: 'SQLite' },
  { value: 'turso', label: 'Turso (libSQL)' },
  { value: 'cloudflare-d1', label: 'Cloudflare D1' },
  { value: 'mongodb', label: 'MongoDB' },
  { value: 'firebase', label: 'Firebase / Firestore' },
  { value: 'convex', label: 'Convex' },
  { value: 'redis', label: 'Redis / Upstash' },
  { value: 'dynamodb', label: 'DynamoDB' },
  { value: 'cockroachdb', label: 'CockroachDB' },
  { value: 'clickhouse', label: 'ClickHouse (analytics)' },
  { value: 'xata', label: 'Xata' },
];

export const DEPLOYMENT_OPTIONS = [
  { value: 'ai-pilih', label: 'Biarkan AI pilih' },
  { value: 'vercel', label: 'Vercel' },
  { value: 'netlify', label: 'Netlify' },
  { value: 'cloudflare-pages', label: 'Cloudflare Pages / Workers' },
  { value: 'railway', label: 'Railway' },
  { value: 'render', label: 'Render' },
  { value: 'fly', label: 'Fly.io' },
  { value: 'koyeb', label: 'Koyeb' },
  { value: 'northflank', label: 'Northflank' },
  { value: 'deno-deploy', label: 'Deno Deploy' },
  { value: 'aws', label: 'AWS (Amplify/ECS/Lambda)' },
  { value: 'gcp', label: 'Google Cloud (Cloud Run)' },
  { value: 'azure', label: 'Azure (App Service)' },
  { value: 'hetzner', label: 'Hetzner Cloud' },
  { value: 'digitalocean', label: 'DigitalOcean (App Platform)' },
  { value: 'vps', label: 'VPS (manual)' },
  { value: 'coolify', label: 'Coolify (self-host PaaS)' },
  { value: 'docker', label: 'Docker / Kubernetes (self-host)' },
];

export const EXPERIENCE_OPTIONS = [
  { value: '', label: 'Belum diisi' },
  { value: 'beginner', label: 'Pemula — belum pernah atau baru mulai ngoding' },
  { value: 'intermediate', label: 'Menengah — sudah bisa bikin project sendiri' },
  { value: 'expert', label: 'Ahli — pengalaman production & tim' },
];

export const BUDGET_OPTIONS = [
  { value: '', label: 'Belum diisi' },
  { value: 'Belum tahu', label: 'Belum tahu' },
  { value: '< Rp 100 ribu/bulan', label: '< Rp 100 ribu/bulan' },
  { value: 'Rp 100 ribu – 1 juta/bulan', label: 'Rp 100 ribu – 1 juta/bulan' },
  { value: '> Rp 1 juta/bulan', label: '> Rp 1 juta/bulan' },
];

export const TECH_FIELDS = [
  { key: 'backend', label: 'Backend', options: BACKEND_OPTIONS },
  { key: 'database', label: 'Database', options: DATABASE_OPTIONS },
  { key: 'frontend', label: 'Frontend', options: FRONTEND_OPTIONS },
  { key: 'deployment', label: 'Deployment', options: DEPLOYMENT_OPTIONS },
];

export const DEFAULT_TECH_STACK = {
  backend: 'ai-pilih',
  database: 'ai-pilih',
  frontend: 'ai-pilih',
  deployment: 'ai-pilih',
};

export function labelFor(options, value) {
  const found = options.find((o) => o.value === value);
  return found ? found.label : (value || '-');
}

export function stackLabels(stack) {
  const s = stack || DEFAULT_TECH_STACK;
  return {
    backend: labelFor(BACKEND_OPTIONS, s.backend),
    database: labelFor(DATABASE_OPTIONS, s.database),
    frontend: labelFor(FRONTEND_OPTIONS, s.frontend),
    deployment: labelFor(DEPLOYMENT_OPTIONS, s.deployment),
  };
}
