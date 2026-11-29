"""Export all database models mapped to authoritative PostgreSQL schema."""

from app.database.connection import Base
from app.database.models.auth import (
    User, UserSession, ActivityLog, BusinessProfile, SystemSetting,
    get_business_profile, save_business_profile
)
from app.database.models.product import (
    ProductCategory, PackagingUnit, Product, ProductType, ProductPriceHistory
)
from app.database.models.inventory import (
    InventoryBatch, StockMovement, InventoryTransaction, StockAdjustment,
    StocktakeAudit, StocktakeItem
)
from app.database.models.customer import (
    CustomerCategory, CustomerGroup, DeliveryRoute, Area, Customer, CustomerPrice
)
from app.database.models.supplier import Supplier
from app.database.models.sales import (
    SalesInvoice, SalesInvoiceItem, SaleBatchAllocation, SalesReturn, SalesReturnItem, CreditNote
)
from app.database.models.payment import (
    PaymentMethod, CustomerPayment, CustomerPaymentAllocation, CustomerLedgerEntry,
    SupplierPayment, SupplierPaymentAllocation, SupplierLedgerEntry
)
from app.database.models.bottle import (
    BottleInventory, BottleMovement, CustomerBottleLedger, RefillBatch,
    BottleDeposit, BottleDepositTransaction
)
from app.database.models.operations import (
    DailyCashClosing, DeliverySheet, DeliverySheetItem,
    PurchaseInvoice, PurchaseInvoiceItem, ProductionBatch,
    ExpenseCategory, Expense, FinancialAccount, JournalEntry, JournalLine, AuditLog
)

__all__ = [
    "Base",
    "User",
    "UserSession",
    "ActivityLog",
    "BusinessProfile",
    "SystemSetting",
    "get_business_profile",
    "save_business_profile",
    "ProductCategory",
    "PackagingUnit",
    "Product",
    "ProductType",
    "ProductPriceHistory",
    "InventoryBatch",
    "StockMovement",
    "InventoryTransaction",
    "StockAdjustment",
    "StocktakeAudit",
    "StocktakeItem",
    "CustomerCategory",
    "CustomerGroup",
    "DeliveryRoute",
    "Area",
    "Customer",
    "CustomerPrice",
    "Supplier",
    "SalesInvoice",
    "SalesInvoiceItem",
    "SaleBatchAllocation",
    "SalesReturn",
    "SalesReturnItem",
    "CreditNote",
    "PaymentMethod",
    "CustomerPayment",
    "CustomerPaymentAllocation",
    "CustomerLedgerEntry",
    "SupplierPayment",
    "SupplierPaymentAllocation",
    "SupplierLedgerEntry",
    "BottleInventory",
    "BottleMovement",
    "CustomerBottleLedger",
    "RefillBatch",
    "BottleDeposit",
    "BottleDepositTransaction",
    "PurchaseInvoice",
    "PurchaseInvoiceItem",
    "ProductionBatch",
    "ExpenseCategory",
    "Expense",
    "DailyCashClosing",
    "DeliverySheet",
    "DeliverySheetItem",
    "FinancialAccount",
    "JournalEntry",
    "JournalLine",
    "AuditLog",
]
