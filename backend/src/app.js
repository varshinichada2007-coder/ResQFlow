import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import healthRoutes from './routes/healthRoutes.js';
import incidentRoutes from './routes/incidentRoutes.js';
import operationsRoutes from './routes/operationsRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import swarmRoutes from './routes/swarmRoutes.js';
import authRoutes from './routes/authRoutes.js';
import dispatchRoutes from './routes/dispatchRoutes.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.CORS_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        const corsErr = new Error(`Origin '${origin}' not allowed by CORS policy`);
        corsErr.statusCode = 403;
        return callback(corsErr);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

  app.use('/api', healthRoutes);
  app.use('/api', incidentRoutes);
  app.use('/api', operationsRoutes);
  app.use('/api', authRoutes);
  app.use('/api', serviceRoutes);
  app.use('/api', swarmRoutes);
  app.use('/api', dispatchRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
