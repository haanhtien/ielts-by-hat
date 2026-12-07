import app from './app.js';
import { readDb, isSupabaseEnabled } from './db.js';

const PORT = process.env.PORT || 3001;

readDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(
        `IELTS by HAT server running at http://localhost:${PORT} (storage: ${isSupabaseEnabled() ? 'Supabase' : 'Local JSON'})`
      );
    });
  })
  .catch((err) => {
    console.error('Failed to initialize IELTS by HAT storage:', err);
    process.exit(1);
  });
