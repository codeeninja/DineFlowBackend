import './config/env'; // ensure dotenv is loaded before anything else reads process.env
import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import routes from './routes';
import publicShortLinkRoutes from './routes/publicShortLinkRoutes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';

export function createApp(): Application {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.clientUrl,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', routes);
  // Branded short links (Link Manager) - a real short URL (`/l/:slug`)
  // deliberately lives outside the `/api` prefix, same reasoning as any URL
  // shortener: it needs to be short and printable/shareable as-is, resolving
  // with a plain 302 rather than round-tripping through the SPA. See
  // routes/publicShortLinkRoutes.ts and services/shortLinkService.ts.
  app.use('/l', publicShortLinkRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
