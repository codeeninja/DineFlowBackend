import { sequelize } from '../config/database';
import { initRoleModel, Role } from './Role';
import { initPermissionModel, Permission } from './Permission';
import { initRolePermissionModel, RolePermission } from './RolePermission';
import { initUserModel, User } from './User';
import { initRestaurantModel, Restaurant } from './Restaurant';
import { initOrganizationModel, Organization } from './Organization';
import { initRestaurantBranchModel, RestaurantBranch } from './RestaurantBranch';
import { initRestaurantPaymentMethodModel, RestaurantPaymentMethod } from './RestaurantPaymentMethod';
import { initLoyaltySettingsModel, LoyaltySettings } from './LoyaltySettings';
import { initRestaurantUserModel, RestaurantUser } from './RestaurantUser';
import { initCategoryModel, Category } from './Category';
import { initMenuItemModel, MenuItem } from './MenuItem';
import { initMenuItemVariantModel, MenuItemVariant } from './MenuItemVariant';
import { initMenuItemAddonModel, MenuItemAddon } from './MenuItemAddon';
import { initFloorModel, Floor } from './Floor';
import { initRestaurantTableModel, RestaurantTable } from './RestaurantTable';
import { initTableSessionModel, TableSession } from './TableSession';
import { initTableSessionParticipantModel, TableSessionParticipant } from './TableSessionParticipant';
import { initOtpVerificationModel, OtpVerification } from './OtpVerification';
import { initReservationModel, Reservation } from './Reservation';
import { initCustomerModel, Customer } from './Customer';
import { initOrderModel, Order } from './Order';
import { initOrderItemModel, OrderItem } from './OrderItem';
import { initOrderItemAddonModel, OrderItemAddon } from './OrderItemAddon';
import { initRefreshTokenModel, RefreshToken } from './RefreshToken';
import { initInvoiceModel, Invoice } from './Invoice';
import { initPaymentModel, Payment } from './Payment';
import { initRefundModel, Refund } from './Refund';
import { initSupplierModel, Supplier } from './Supplier';
import { initIngredientModel, Ingredient } from './Ingredient';
import { initRecipeIngredientModel, RecipeIngredient } from './RecipeIngredient';
import { initStockMovementModel, StockMovement } from './StockMovement';
import { initPurchaseOrderModel, PurchaseOrder } from './PurchaseOrder';
import { initPurchaseOrderItemModel, PurchaseOrderItem } from './PurchaseOrderItem';
import { initExpenseModel, Expense } from './Expense';
import { initCustomerFeedbackModel, CustomerFeedback } from './CustomerFeedback';
import { initLoyaltyLedgerModel, LoyaltyLedger } from './LoyaltyLedger';
import { initAttendanceRecordModel, AttendanceRecord } from './AttendanceRecord';
import { initShortLinkModel, ShortLink } from './ShortLink';
import { initServerErrorLogModel, ServerErrorLog } from './ServerErrorLog';
import { initRestaurantModuleLicenseModel, RestaurantModuleLicense } from './RestaurantModuleLicense';
import { initRolePageAccessModel, RolePageAccess } from './RolePageAccess';
import { initUserPageAccessOverrideModel, UserPageAccessOverride } from './UserPageAccessOverride';

initRoleModel(sequelize);
initPermissionModel(sequelize);
initRolePermissionModel(sequelize);
initUserModel(sequelize);
initRestaurantModel(sequelize);
initOrganizationModel(sequelize);
initRestaurantBranchModel(sequelize);
initRestaurantPaymentMethodModel(sequelize);
initLoyaltySettingsModel(sequelize);
initRestaurantUserModel(sequelize);
initCategoryModel(sequelize);
initMenuItemModel(sequelize);
initMenuItemVariantModel(sequelize);
initMenuItemAddonModel(sequelize);
initFloorModel(sequelize);
initRestaurantTableModel(sequelize);
initTableSessionModel(sequelize);
initTableSessionParticipantModel(sequelize);
initOtpVerificationModel(sequelize);
initReservationModel(sequelize);
initCustomerModel(sequelize);
initOrderModel(sequelize);
initOrderItemModel(sequelize);
initOrderItemAddonModel(sequelize);
initRefreshTokenModel(sequelize);
initInvoiceModel(sequelize);
initPaymentModel(sequelize);
initRefundModel(sequelize);
initSupplierModel(sequelize);
initIngredientModel(sequelize);
initRecipeIngredientModel(sequelize);
initStockMovementModel(sequelize);
initPurchaseOrderModel(sequelize);
initPurchaseOrderItemModel(sequelize);
initExpenseModel(sequelize);
initCustomerFeedbackModel(sequelize);
initLoyaltyLedgerModel(sequelize);
initAttendanceRecordModel(sequelize);
initShortLinkModel(sequelize);
initServerErrorLogModel(sequelize);
initRestaurantModuleLicenseModel(sequelize);
initRolePageAccessModel(sequelize);
initUserPageAccessOverrideModel(sequelize);

// Role <-> Permission (many-to-many via RolePermission)
Role.belongsToMany(Permission, {
  through: RolePermission,
  foreignKey: 'roleId',
  otherKey: 'permissionId',
  as: 'permissions',
});
Permission.belongsToMany(Role, {
  through: RolePermission,
  foreignKey: 'permissionId',
  otherKey: 'roleId',
  as: 'roles',
});

// Restaurant -> its own custom Roles (system/baseline roles have
// restaurantId: null and are NOT included here - see models/Role.ts and
// services/customRoleService.ts).
Restaurant.hasMany(Role, { foreignKey: 'restaurantId', as: 'customRoles' });
Role.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Organization -> Restaurants: the company/brand that can own one or more
// restaurant tenants. See models/Organization.ts and
// server/src/services/organizationService.ts.
Organization.hasMany(Restaurant, { foreignKey: 'organizationId', as: 'restaurants' });
Restaurant.belongsTo(Organization, { foreignKey: 'organizationId', as: 'organization' });

// Restaurant -> Branches
Restaurant.hasMany(RestaurantBranch, { foreignKey: 'restaurantId', as: 'branches' });
RestaurantBranch.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Restaurant -> Payment methods (Settings module - which payment methods
// this restaurant accepts; see server/src/services/settingsService.ts).
Restaurant.hasMany(RestaurantPaymentMethod, { foreignKey: 'restaurantId', as: 'paymentMethods' });
RestaurantPaymentMethod.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Restaurant -> Loyalty settings (Settings module - configurable loyalty
// accrual/redemption rules; see server/src/services/{settingsService,
// loyaltyService}.ts). One row per restaurant, created lazily.
Restaurant.hasOne(LoyaltySettings, { foreignKey: 'restaurantId', as: 'loyaltySettings' });
LoyaltySettings.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Restaurant <-> User via RestaurantUser
Restaurant.hasMany(RestaurantUser, { foreignKey: 'restaurantId', as: 'restaurantUsers' });
RestaurantUser.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

User.hasMany(RestaurantUser, { foreignKey: 'userId', as: 'restaurantMemberships' });
RestaurantUser.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Role.hasMany(RestaurantUser, { foreignKey: 'roleId', as: 'restaurantUsers' });
RestaurantUser.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });

// Restaurant -> Categories -> MenuItems -> Variants/Addons
Restaurant.hasMany(Category, { foreignKey: 'restaurantId', as: 'categories' });
Category.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Restaurant.hasMany(MenuItem, { foreignKey: 'restaurantId', as: 'menuItems' });
MenuItem.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Category.hasMany(MenuItem, { foreignKey: 'categoryId', as: 'menuItems' });
MenuItem.belongsTo(Category, { foreignKey: 'categoryId', as: 'category' });

MenuItem.hasMany(MenuItemVariant, { foreignKey: 'menuItemId', as: 'variants' });
MenuItemVariant.belongsTo(MenuItem, { foreignKey: 'menuItemId', as: 'menuItem' });

MenuItem.hasMany(MenuItemAddon, { foreignKey: 'menuItemId', as: 'addons' });
MenuItemAddon.belongsTo(MenuItem, { foreignKey: 'menuItemId', as: 'menuItem' });

// Restaurant -> Floors -> Tables -> Sessions; Restaurant -> Tables -> Reservations
Restaurant.hasMany(Floor, { foreignKey: 'restaurantId', as: 'floors' });
Floor.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Restaurant.hasMany(RestaurantTable, { foreignKey: 'restaurantId', as: 'tables' });
RestaurantTable.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Floor.hasMany(RestaurantTable, { foreignKey: 'floorId', as: 'tables' });
RestaurantTable.belongsTo(Floor, { foreignKey: 'floorId', as: 'floor' });

RestaurantTable.hasMany(TableSession, { foreignKey: 'tableId', as: 'sessions' });
TableSession.belongsTo(RestaurantTable, { foreignKey: 'tableId', as: 'table' });

User.hasMany(TableSession, { foreignKey: 'openedBy', as: 'openedTableSessions' });
TableSession.belongsTo(User, { foreignKey: 'openedBy', as: 'openedByUser' });

// Group ordering: verified participants of a table's active session (see
// groupOrderService.ts). OtpVerification rows are looked up directly by id
// and don't need a Sequelize association (never `include`d).
TableSession.hasMany(TableSessionParticipant, { foreignKey: 'tableSessionId', as: 'participants' });
TableSessionParticipant.belongsTo(TableSession, { foreignKey: 'tableSessionId', as: 'tableSession' });

Restaurant.hasMany(Reservation, { foreignKey: 'restaurantId', as: 'reservations' });
Reservation.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

RestaurantTable.hasMany(Reservation, { foreignKey: 'tableId', as: 'reservations' });
Reservation.belongsTo(RestaurantTable, { foreignKey: 'tableId', as: 'table' });

// Restaurant -> Customers (repeat-customer lookup by phone, scoped per restaurant)
Restaurant.hasMany(Customer, { foreignKey: 'restaurantId', as: 'customers' });
Customer.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Customer CRM: feedback/ratings (per customer and optionally per order) and
// the loyalty-points award ledger (one row per order that has ever accrued
// points - see server/src/services/{customerService,loyaltyService}.ts).
Restaurant.hasMany(CustomerFeedback, { foreignKey: 'restaurantId', as: 'customerFeedback' });
CustomerFeedback.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Customer.hasMany(CustomerFeedback, { foreignKey: 'customerId', as: 'feedback' });
CustomerFeedback.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

Customer.hasMany(LoyaltyLedger, { foreignKey: 'customerId', as: 'loyaltyEntries' });
LoyaltyLedger.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

// Orders & order items (see server/src/services/orderService.ts for the
// business logic that creates/transitions these).
Restaurant.hasMany(Order, { foreignKey: 'restaurantId', as: 'orders' });
Order.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

RestaurantBranch.hasMany(Order, { foreignKey: 'branchId', as: 'orders' });
Order.belongsTo(RestaurantBranch, { foreignKey: 'branchId', as: 'branch' });

RestaurantTable.hasMany(Order, { foreignKey: 'tableId', as: 'orders' });
Order.belongsTo(RestaurantTable, { foreignKey: 'tableId', as: 'table' });

TableSession.hasMany(Order, { foreignKey: 'tableSessionId', as: 'orders' });
Order.belongsTo(TableSession, { foreignKey: 'tableSessionId', as: 'tableSession' });

Customer.hasMany(Order, { foreignKey: 'customerId', as: 'orders' });
Order.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

User.hasMany(Order, { foreignKey: 'createdByUserId', as: 'createdOrders' });
Order.belongsTo(User, { foreignKey: 'createdByUserId', as: 'createdByUser' });

TableSessionParticipant.hasMany(Order, { foreignKey: 'participantId', as: 'orders' });
Order.belongsTo(TableSessionParticipant, { foreignKey: 'participantId', as: 'participant' });

Order.hasMany(CustomerFeedback, { foreignKey: 'orderId', as: 'feedback' });
CustomerFeedback.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

Order.hasOne(LoyaltyLedger, { foreignKey: 'orderId', as: 'loyaltyEntry' });
LoyaltyLedger.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

Order.hasMany(OrderItem, { foreignKey: 'orderId', as: 'items' });
OrderItem.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

MenuItem.hasMany(OrderItem, { foreignKey: 'menuItemId', as: 'orderItems' });
OrderItem.belongsTo(MenuItem, { foreignKey: 'menuItemId', as: 'menuItem' });

MenuItemVariant.hasMany(OrderItem, { foreignKey: 'variantId', as: 'orderItems' });
OrderItem.belongsTo(MenuItemVariant, { foreignKey: 'variantId', as: 'variant' });

OrderItem.hasMany(OrderItemAddon, { foreignKey: 'orderItemId', as: 'addons' });
OrderItemAddon.belongsTo(OrderItem, { foreignKey: 'orderItemId', as: 'orderItem' });

MenuItemAddon.hasMany(OrderItemAddon, { foreignKey: 'addonId', as: 'orderItemAddons' });
OrderItemAddon.belongsTo(MenuItemAddon, { foreignKey: 'addonId', as: 'addon' });

// A user can have many concurrent sessions (one refresh-token row each).
User.hasMany(RefreshToken, { foreignKey: 'userId', as: 'refreshTokens' });
RefreshToken.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Billing: Invoices (one per order), Payments (many per order - partial/
// split payments by method) and Refunds (many per payment). See
// server/src/services/billingService.ts for the business logic.
Order.hasOne(Invoice, { foreignKey: 'orderId', as: 'invoice' });
Invoice.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

Restaurant.hasMany(Invoice, { foreignKey: 'restaurantId', as: 'invoices' });
Invoice.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Order.hasMany(Payment, { foreignKey: 'orderId', as: 'payments' });
Payment.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

Restaurant.hasMany(Payment, { foreignKey: 'restaurantId', as: 'payments' });
Payment.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

User.hasMany(Payment, { foreignKey: 'recordedByUserId', as: 'recordedPayments' });
Payment.belongsTo(User, { foreignKey: 'recordedByUserId', as: 'recordedByUser' });

Payment.hasMany(Refund, { foreignKey: 'paymentId', as: 'refunds' });
Refund.belongsTo(Payment, { foreignKey: 'paymentId', as: 'payment' });

User.hasMany(Refund, { foreignKey: 'authorizedByUserId', as: 'authorizedRefunds' });
Refund.belongsTo(User, { foreignKey: 'authorizedByUserId', as: 'authorizedByUser' });

// Inventory: Suppliers -> Ingredients -> Recipes (per MenuItem) / Purchase
// Orders -> Stock Movements (the audit trail). See
// server/src/services/{ingredientService,recipeService,purchaseOrderService,
// stockService}.ts for the business logic.
Restaurant.hasMany(Supplier, { foreignKey: 'restaurantId', as: 'suppliers' });
Supplier.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Restaurant.hasMany(Ingredient, { foreignKey: 'restaurantId', as: 'ingredients' });
Ingredient.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Supplier.hasMany(Ingredient, { foreignKey: 'supplierId', as: 'ingredients' });
Ingredient.belongsTo(Supplier, { foreignKey: 'supplierId', as: 'supplier' });

MenuItem.hasMany(RecipeIngredient, { foreignKey: 'menuItemId', as: 'recipeIngredients' });
RecipeIngredient.belongsTo(MenuItem, { foreignKey: 'menuItemId', as: 'menuItem' });

Ingredient.hasMany(RecipeIngredient, { foreignKey: 'ingredientId', as: 'recipeLines' });
RecipeIngredient.belongsTo(Ingredient, { foreignKey: 'ingredientId', as: 'ingredient' });

Restaurant.hasMany(StockMovement, { foreignKey: 'restaurantId', as: 'stockMovements' });
StockMovement.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Ingredient.hasMany(StockMovement, { foreignKey: 'ingredientId', as: 'stockMovements' });
StockMovement.belongsTo(Ingredient, { foreignKey: 'ingredientId', as: 'ingredient' });

Order.hasMany(StockMovement, { foreignKey: 'relatedOrderId', as: 'stockMovements' });
StockMovement.belongsTo(Order, { foreignKey: 'relatedOrderId', as: 'relatedOrder' });

OrderItem.hasMany(StockMovement, { foreignKey: 'relatedOrderItemId', as: 'stockMovements' });
StockMovement.belongsTo(OrderItem, { foreignKey: 'relatedOrderItemId', as: 'relatedOrderItem' });

User.hasMany(StockMovement, { foreignKey: 'performedByUserId', as: 'performedStockMovements' });
StockMovement.belongsTo(User, { foreignKey: 'performedByUserId', as: 'performedByUser' });

Restaurant.hasMany(PurchaseOrder, { foreignKey: 'restaurantId', as: 'purchaseOrders' });
PurchaseOrder.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Supplier.hasMany(PurchaseOrder, { foreignKey: 'supplierId', as: 'purchaseOrders' });
PurchaseOrder.belongsTo(Supplier, { foreignKey: 'supplierId', as: 'supplier' });

User.hasMany(PurchaseOrder, { foreignKey: 'createdByUserId', as: 'createdPurchaseOrders' });
PurchaseOrder.belongsTo(User, { foreignKey: 'createdByUserId', as: 'createdByUser' });

PurchaseOrder.hasMany(PurchaseOrderItem, { foreignKey: 'purchaseOrderId', as: 'items' });
PurchaseOrderItem.belongsTo(PurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });

Ingredient.hasMany(PurchaseOrderItem, { foreignKey: 'ingredientId', as: 'purchaseOrderItems' });
PurchaseOrderItem.belongsTo(Ingredient, { foreignKey: 'ingredientId', as: 'ingredient' });

StockMovement.belongsTo(PurchaseOrder, { foreignKey: 'relatedPurchaseOrderId', as: 'relatedPurchaseOrder' });
PurchaseOrder.hasMany(StockMovement, { foreignKey: 'relatedPurchaseOrderId', as: 'stockMovements' });

Restaurant.hasMany(Expense, { foreignKey: 'restaurantId', as: 'expenses' });
Expense.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

User.hasMany(Expense, { foreignKey: 'addedByUserId', as: 'addedExpenses' });
Expense.belongsTo(User, { foreignKey: 'addedByUserId', as: 'addedByUser' });

// Staff Attendance: one AttendanceRecord per (restaurant, staff user, day).
// See server/src/services/attendanceService.ts for the business logic.
Restaurant.hasMany(AttendanceRecord, { foreignKey: 'restaurantId', as: 'attendanceRecords' });
AttendanceRecord.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

User.hasMany(AttendanceRecord, { foreignKey: 'userId', as: 'attendanceRecords' });
AttendanceRecord.belongsTo(User, { foreignKey: 'userId', as: 'user' });

User.hasMany(AttendanceRecord, { foreignKey: 'markedByUserId', as: 'markedAttendanceRecords' });
AttendanceRecord.belongsTo(User, { foreignKey: 'markedByUserId', as: 'markedByUser' });

// System Error Monitor: persisted log of server-side errors caught by
// middleware/errorHandler.ts - see services/errorLogService.ts. `restaurantId`
// is nullable (many errors happen before a restaurant is resolved, e.g. auth
// failures) and deliberately has no DB-level FK constraint, so this
// association is for convenience only - never `include`d.
Restaurant.hasMany(ServerErrorLog, { foreignKey: 'restaurantId', as: 'errorLogs' });
ServerErrorLog.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Link Manager: branded short links (/l/:slug) for a restaurant's marketing
// use - menu/payment/portal/custom destinations, with click tracking. See
// server/src/services/shortLinkService.ts for the business logic and
// server/src/routes/publicShortLinkRoutes.ts for the public redirect.
Restaurant.hasMany(ShortLink, { foreignKey: 'restaurantId', as: 'shortLinks' });
ShortLink.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

User.hasMany(ShortLink, { foreignKey: 'createdByUserId', as: 'createdShortLinks' });
ShortLink.belongsTo(User, { foreignKey: 'createdByUserId', as: 'createdByUser' });

// Platform module licensing: per-restaurant feature toggles set by the
// platform superadmin. See server/src/constants/moduleLicensing.ts and
// server/src/services/moduleLicensingService.ts. Absence of a row for a given
// module means "enabled" - this table only ever holds explicit overrides.
Restaurant.hasMany(RestaurantModuleLicense, { foreignKey: 'restaurantId', as: 'moduleLicenses' });
RestaurantModuleLicense.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Page-level access control (see server/src/constants/pageAccess.ts and
// server/src/services/pageAccessService.ts): RolePageAccess holds explicit
// per-(restaurant, role, page) overrides of the static navConfig.ts default;
// UserPageAccessOverride holds explicit per-(restaurant, user, page)
// exceptions, checked with the highest priority of the two.
Restaurant.hasMany(RolePageAccess, { foreignKey: 'restaurantId', as: 'rolePageAccess' });
RolePageAccess.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Role.hasMany(RolePageAccess, { foreignKey: 'roleId', as: 'pageAccess' });
RolePageAccess.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });

Restaurant.hasMany(UserPageAccessOverride, { foreignKey: 'restaurantId', as: 'userPageAccessOverrides' });
UserPageAccessOverride.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

User.hasMany(UserPageAccessOverride, { foreignKey: 'userId', as: 'pageAccessOverrides' });
UserPageAccessOverride.belongsTo(User, { foreignKey: 'userId', as: 'user' });

export {
  sequelize,
  Role,
  Permission,
  RolePermission,
  User,
  Restaurant,
  Organization,
  RestaurantBranch,
  RestaurantPaymentMethod,
  LoyaltySettings,
  RestaurantUser,
  Category,
  MenuItem,
  MenuItemVariant,
  MenuItemAddon,
  Floor,
  RestaurantTable,
  TableSession,
  TableSessionParticipant,
  OtpVerification,
  Reservation,
  Customer,
  Order,
  OrderItem,
  OrderItemAddon,
  RefreshToken,
  Invoice,
  Payment,
  Refund,
  Supplier,
  Ingredient,
  RecipeIngredient,
  StockMovement,
  PurchaseOrder,
  PurchaseOrderItem,
  Expense,
  CustomerFeedback,
  LoyaltyLedger,
  AttendanceRecord,
  ServerErrorLog,
  ShortLink,
  RestaurantModuleLicense,
  RolePageAccess,
  UserPageAccessOverride,
};
