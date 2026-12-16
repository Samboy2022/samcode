import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://samcode.dev',
  base: '/docs',
  integrations: [
    starlight({
      title: 'SamCode Docs',
      description: 'The open-source coding agent that works with any model.',
      social: {
        github: 'https://github.com/samcode-org/samcode',
      },
      sidebar: [
        {
          label: 'Guides',
          autogenerate: { directory: 'guides' },
        },
      ],
    }),
  ],
});
