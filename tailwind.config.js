/** Tailwind build config (replaces the former in-browser CDN config in index.html). */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './js/**/*.js'],
  theme: {
    extend: {
      colors: {
        knex: {
          orange: '#FF5E00',
          yellow: '#FFB800',
          blue: '#0072CE',
          green: '#00A859',
          red: '#E52420',
          purple: '#792484',
          dark: '#0d1117',
          panel: '#161b22',
          border: '#30363d',
          accent: '#38bdf8'
        }
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', 'Consolas', '"Fira Code"', 'monospace'],
        tech: ['"Rajdhani"', 'Inter', 'system-ui', 'sans-serif']
      }
    }
  }
};

