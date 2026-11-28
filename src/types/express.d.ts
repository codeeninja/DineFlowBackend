import { RestaurantContext } from '../middleware/restaurantContext';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        isSuperAdmin: boolean;
      };
      restaurantContext?: RestaurantContext;
    }
  }
}

export {};
