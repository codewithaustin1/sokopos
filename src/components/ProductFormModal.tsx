import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  X,
  Barcode,
  Save,
  Sparkles,
  Trash2,
  Camera,
  CheckCircle2,
  FileCheck,
  Upload,
  Loader2,
  AlertCircle,
  RotateCcw,
  Search,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { KraItemTypeCode, KraTaxTypeCode, Product } from '../types';
import {
  DEFAULT_KRA_ITEM_CLASS_CODE,
  getExpectedTaxRateForCode,
  isValidKraItemClassCode,
  KRA_ITEM_CLASS_CODE_OPTIONS,
  KRA_ITEM_TYPE_OPTIONS,
  KRA_ORIGIN_COUNTRY_OPTIONS,
  KRA_PACKAGE_UNIT_OPTIONS,
  KRA_QUANTITY_UNIT_OPTIONS,
  LEGACY_INVALID_KRA_ITEM_CLASS_CODES,
  normalizeKraItemClassCode,
  normalizeOriginNationCode,
  parseKraLeviesInput,
} from '../utils/etimsFiscalMapper';
import { usePos } from '../context/PosContext';
import { PackageScannerModal } from './PackageScannerModal';
import { ParsedProductPackage } from '../types/aiVision';
import { ModalOverlay } from './common/MotionPrimitives';
import { ProductThumbnail } from './common/ProductThumbnail';
import { optimizeProductPhotoToWebp } from '../utils/imageOptimizer';
import {
  uploadProductPhotoToR2,
  deleteR2Object,
  warmProductPhotoCache,
  evictProductPhotoCache,
  extractR2KeyFromUrl,
} from '../lib/r2StorageService';
import { isDemoBusinessId } from '../lib/firestoreService';

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  productToEdit?: Product | null;
  initialAiProduct?: ParsedProductPackage | null;
  initialDraftProduct?: Partial<Product> | null;
  initialBarcode?: string;
}

interface StagedProductPhoto {
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  sizeKb: number;
  format: string;
  fileName: string;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  onClose,
  productToEdit,
  initialAiProduct,
  initialDraftProduct,
  initialBarcode,
}) => {
  const {
    categories,
    categoryList,
    locations,
    suppliers,
    addProduct,
    updateProduct,
    deleteProduct,
    currentLocation,
    currentBusiness,
    isOnline,
    showToast,
  } = usePos();

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState('Flour & Grains');
  const [supplierId, setSupplierId] = useState('');
  const [buyingPrice, setBuyingPrice] = useState('100');
  const [sellingPrice, setSellingPrice] = useState('130');
  const [unit, setUnit] = useState('packet');
  const [taxTypeCode, setTaxTypeCode] = useState<'AUTO' | KraTaxTypeCode>('AUTO');
  const [itemTypeCode, setItemTypeCode] = useState<KraItemTypeCode>('2');
  const [itemClassCode, setItemClassCode] = useState('');
  const [classSearchQuery, setClassSearchQuery] = useState('');
  const [isClassPickerOpen, setIsClassPickerOpen] = useState(false);
  const [packageUnitCode, setPackageUnitCode] = useState('CT');
  const [quantityUnitCode, setQuantityUnitCode] = useState('U');
  const [originNationCode, setOriginNationCode] = useState('KE');
  const [insurableSetting, setInsurableSetting] = useState<'UNSET' | 'TRUE' | 'FALSE'>('UNSET');
  const [leviesInput, setLeviesInput] = useState('');
  const [showAdvancedKraOptions, setShowAdvancedKraOptions] = useState(false);
  const [reorderPoint, setReorderPoint] = useState('15');
  const [description, setDescription] = useState('');
  const [initialStocks, setInitialStocks] = useState<Record<string, number>>({});
  const [isAiScannerOpen, setIsAiScannerOpen] = useState(false);
  const [aiPopulatedNotice, setAiPopulatedNotice] = useState<string | null>(null);

  // Product photography states
  const [stagedPhoto, setStagedPhoto] = useState<StagedProductPhoto | null>(null);
  const [pendingRemovePhoto, setPendingRemovePhoto] = useState(false);
  const [isOptimizingPhoto, setIsOptimizingPhoto] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const isDemoStore = isDemoBusinessId(currentBusiness?.id);

  const selectedCategoryColor = useMemo(() => {
    const match = categoryList.find(
      (c) => c.name.trim().toLowerCase() === category.trim().toLowerCase()
    );
    return match?.color || null;
  }, [categoryList, category]);

  const filteredKraClassOptions = useMemo(() => {
    const q = classSearchQuery.trim().toLowerCase();
    if (!q) return KRA_ITEM_CLASS_CODE_OPTIONS;
    return KRA_ITEM_CLASS_CODE_OPTIONS.filter(
      (opt) => opt.code.includes(q) || opt.label.toLowerCase().includes(q)
    );
  }, [classSearchQuery]);

  const selectedKraClassLabel = useMemo(() => {
    if (!itemClassCode) return '';
    return KRA_ITEM_CLASS_CODE_OPTIONS.find((o) => o.code === itemClassCode)?.label || '';
  }, [itemClassCode]);

  const isServiceItem = itemTypeCode === '3';

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore stop error
        }
      });
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
  }, []);

  const clearStagedPhoto = useCallback(() => {
    setStagedPhoto((prev) => {
      if (prev?.previewUrl) {
        try {
          URL.revokeObjectURL(prev.previewUrl);
        } catch {
          // ignore revoke error
        }
      }
      return null;
    });
  }, []);

  useEffect(() => {
    if (!isCameraOpen || !cameraStreamRef.current || !videoRef.current) return;
    const videoEl = videoRef.current;
    videoEl.srcObject = cameraStreamRef.current;
    videoEl.play().catch(() => {
      // autoplay blocked fallback
    });
  }, [isCameraOpen]);

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      clearStagedPhoto();
      setPendingRemovePhoto(false);
      setPhotoError(null);
      setCameraError(null);
      setIsOptimizingPhoto(false);
      setIsUploadingPhoto(false);
      setUploadProgress(0);
    }
  }, [isOpen, stopCameraStream, clearStagedPhoto]);

  useEffect(() => {
    return () => {
      stopCameraStream();
      clearStagedPhoto();
    };
  }, [stopCameraStream, clearStagedPhoto]);

  useEffect(() => {
    clearStagedPhoto();
    setPendingRemovePhoto(false);
    setPhotoError(null);
    setCameraError(null);
    stopCameraStream();

    if (productToEdit) {
      setName(productToEdit.name);
      setSku(productToEdit.sku);
      setBarcode(productToEdit.barcode);
      setCategory(productToEdit.category || 'All');
      setSupplierId(productToEdit.supplierId || '');
      setBuyingPrice(productToEdit.buyingPrice.toString());
      setSellingPrice(productToEdit.sellingPrice.toString());
      setUnit(productToEdit.unit);
      setTaxTypeCode(productToEdit.taxTypeCode || 'AUTO');
      setItemTypeCode(productToEdit.itemTypeCode || '2');
      setItemClassCode(
        productToEdit.itemClassCode &&
          !LEGACY_INVALID_KRA_ITEM_CLASS_CODES.has(
            normalizeKraItemClassCode(productToEdit.itemClassCode)
          )
          ? normalizeKraItemClassCode(productToEdit.itemClassCode)
          : ''
      );
      setClassSearchQuery('');
      setIsClassPickerOpen(false);
      setPackageUnitCode(productToEdit.packageUnitCode || (productToEdit.itemTypeCode === '3' ? 'NT' : 'CT'));
      setQuantityUnitCode(productToEdit.quantityUnitCode || 'U');
      const editOrigin = normalizeOriginNationCode(productToEdit.originNationCode) || 'KE';
      const editLevies = Array.isArray(productToEdit.levies) ? productToEdit.levies.join(', ') : '';
      const editInsurable: 'UNSET' | 'TRUE' | 'FALSE' =
        productToEdit.insurable === true
          ? 'TRUE'
          : productToEdit.insurable === false
          ? 'FALSE'
          : 'UNSET';
      setOriginNationCode(editOrigin);
      setLeviesInput(editLevies);
      setInsurableSetting(editInsurable);
      setShowAdvancedKraOptions(editOrigin !== 'KE' || Boolean(editLevies) || editInsurable !== 'UNSET');
      setReorderPoint(productToEdit.reorderPoint.toString());
      setDescription(productToEdit.description || '');
      setInitialStocks(productToEdit.stockByLocation);
      setAiPopulatedNotice(null);
    } else if (initialAiProduct) {
      applyAiParsedData(initialAiProduct);
    } else if (initialDraftProduct) {
      const randNum = Math.floor(1000 + Math.random() * 9000);
      setName(initialDraftProduct.name ? `${initialDraftProduct.name} (Copy)` : '');
      setSku(`SKU-${randNum}`);
      setBarcode(`616${Math.floor(100000000 + Math.random() * 900000000)}`);
      const defaultCat = categories.find((c) => c !== 'All') || categories[0] || 'All';
      setCategory(initialDraftProduct.category || defaultCat);
      setSupplierId(initialDraftProduct.supplierId || '');
      setBuyingPrice(String(initialDraftProduct.buyingPrice ?? 120));
      setSellingPrice(String(initialDraftProduct.sellingPrice ?? 150));
      setUnit(initialDraftProduct.unit || 'packet');
      setTaxTypeCode(initialDraftProduct.taxTypeCode || 'AUTO');
      setItemTypeCode(initialDraftProduct.itemTypeCode || '2');
      setItemClassCode(
        initialDraftProduct.itemClassCode &&
          !LEGACY_INVALID_KRA_ITEM_CLASS_CODES.has(
            normalizeKraItemClassCode(initialDraftProduct.itemClassCode)
          )
          ? normalizeKraItemClassCode(initialDraftProduct.itemClassCode)
          : ''
      );
      setClassSearchQuery('');
      setIsClassPickerOpen(false);
      setPackageUnitCode(initialDraftProduct.packageUnitCode || (initialDraftProduct.itemTypeCode === '3' ? 'NT' : 'CT'));
      setQuantityUnitCode(initialDraftProduct.quantityUnitCode || 'U');
      const draftOrigin = normalizeOriginNationCode(initialDraftProduct.originNationCode) || 'KE';
      const draftLevies = Array.isArray(initialDraftProduct.levies) ? initialDraftProduct.levies.join(', ') : '';
      const draftInsurable: 'UNSET' | 'TRUE' | 'FALSE' =
        initialDraftProduct.insurable === true
          ? 'TRUE'
          : initialDraftProduct.insurable === false
          ? 'FALSE'
          : 'UNSET';
      setOriginNationCode(draftOrigin);
      setLeviesInput(draftLevies);
      setInsurableSetting(draftInsurable);
      setShowAdvancedKraOptions(draftOrigin !== 'KE' || Boolean(draftLevies) || draftInsurable !== 'UNSET');
      setReorderPoint(String(initialDraftProduct.reorderPoint ?? 15));
      setDescription(initialDraftProduct.description || '');
      setInitialStocks(
        initialDraftProduct.stockByLocation
          ? { ...initialDraftProduct.stockByLocation }
          : locations.reduce<Record<string, number>>((acc, loc) => ({ ...acc, [loc.id]: 0 }), {})
      );
      setAiPopulatedNotice(null);
    } else {
      // Reset for new product
      setName('');
      const randNum = Math.floor(1000 + Math.random() * 9000);
      setSku(`SKU-${randNum}`);
      setBarcode(initialBarcode ? initialBarcode.trim() : `616${Math.floor(100000000 + Math.random() * 900000000)}`);
      const defaultCat = categories.find((c) => c !== 'All') || categories[0] || 'All';
      setCategory(defaultCat);
      setSupplierId('');
      setBuyingPrice('120');
      setSellingPrice('150');
      setUnit('packet');
      setTaxTypeCode('AUTO');
      setItemTypeCode('2');
      setItemClassCode('');
      setClassSearchQuery('');
      setIsClassPickerOpen(false);
      setPackageUnitCode('CT');
      setQuantityUnitCode('U');
      setOriginNationCode('KE');
      setLeviesInput('');
      setInsurableSetting('UNSET');
      setShowAdvancedKraOptions(false);
      setReorderPoint('20');
      setDescription('');
      setAiPopulatedNotice(null);
      // Default stock 25 across locations
      const defaultStocks: Record<string, number> = {};
      locations.forEach((loc) => {
        defaultStocks[loc.id] = 25;
      });
      setInitialStocks(defaultStocks);
    }
  }, [
    productToEdit,
    initialAiProduct,
    initialDraftProduct,
    initialBarcode,
    isOpen,
    categories,
    locations,
    clearStagedPhoto,
    stopCameraStream,
  ]);

  const applyAiParsedData = (data: ParsedProductPackage) => {
    setName(data.productName);
    setBarcode(data.barcode);
    if (data.category && categories.includes(data.category)) {
      setCategory(data.category);
    }
    setBuyingPrice(data.suggestedBuyingPrice.toString());
    setSellingPrice(data.suggestedSellingPrice.toString());
    setUnit(data.unit || 'packet');
    setReorderPoint((data.suggestedReorderPoint || 15).toString());
    setDescription(data.description || `Extracted via Gemini Vision from ${data.brand} packaging`);
    setAiPopulatedNotice(`Auto-populated from ${data.brand} packaging via Gemini Vision AI`);
  };

  const generateBarcode = () => {
    setBarcode(`616${Math.floor(100000000 + Math.random() * 900000000)}`);
  };

  const processPhotoSource = async (source: Blob | File, originalName: string) => {
    setIsOptimizingPhoto(true);
    setPhotoError(null);
    setCameraError(null);
    try {
      const optimized = await optimizeProductPhotoToWebp(source, originalName);
      const previewUrl = URL.createObjectURL(optimized.blob);
      const baseSlug = (name.trim() || sku.trim() || 'product')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'product';

      setStagedPhoto((prev) => {
        if (prev?.previewUrl) {
          try {
            URL.revokeObjectURL(prev.previewUrl);
          } catch {
            // ignore revoke error
          }
        }
        return {
          blob: optimized.blob,
          previewUrl,
          width: optimized.width,
          height: optimized.height,
          sizeKb: optimized.sizeKb,
          format: optimized.format,
          fileName: `${baseSlug}.${optimized.extension}`,
        };
      });
      setPendingRemovePhoto(false);
    } catch (err: any) {
      setPhotoError(err?.message || 'Unable to process this product image.');
    } finally {
      setIsOptimizingPhoto(false);
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processPhotoSource(file, file.name);
  };

  const handleOpenCamera = async () => {
    setCameraError(null);
    setPhotoError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera capture is unavailable in this browser. Upload a photo file instead.');
      return;
    }

    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1024 },
          height: { ideal: 1024 },
        },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setIsCameraOpen(true);
    } catch (err: any) {
      const msg =
        err?.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access or choose an image file.'
          : err?.name === 'NotFoundError'
          ? 'No camera device found on this terminal. Choose an image file instead.'
          : 'Could not start camera preview. Choose an image file instead.';
      setCameraError(msg);
    }
  };

  const handleCaptureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera stream is not ready yet. Wait a moment and try again.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError('Canvas capture failed in this browser.');
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCameraStream();

    const capturedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92)
    );
    if (!capturedBlob) {
      setPhotoError('Failed to capture camera snapshot.');
      return;
    }
    await processPhotoSource(capturedBlob, `camera-${Date.now()}.jpg`);
  };

  const handleModalClose = () => {
    if (isUploadingPhoto) return;
    stopCameraStream();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isUploadingPhoto || isOptimizingPhoto) return;

    const bPrice = parseFloat(buyingPrice) || 0;
    const sPrice = parseFloat(sellingPrice) || 0;
    const reorder = parseInt(reorderPoint, 10) || 10;
    const finalCat = category?.trim() || 'All';
    const chosenSupplier = suppliers.find((s) => s.id === supplierId);
    const suppName = chosenSupplier ? chosenSupplier.name : null;

    const resolvedExplicitCode = taxTypeCode === 'AUTO' ? undefined : taxTypeCode;
    const explicitRate =
      resolvedExplicitCode ? getExpectedTaxRateForCode(resolvedExplicitCode) ?? 0.16 : undefined;

    const targetProductId =
      productToEdit?.id ||
      `prod-${Date.now()}-${Math.random().toString(36).substring(2, 8)}-${Math.floor(1000 + Math.random() * 9000)}`;

    const existingImageUrl = productToEdit?.imageUrl || null;
    const existingR2Key =
      productToEdit?.imageR2Key || extractR2KeyFromUrl(existingImageUrl) || null;

    let photoPatch: {
      imageUrl?: string | null;
      imageR2Key?: string | null;
      imageUpdatedAt?: string | null;
    } = {};

    if (stagedPhoto) {
      if (isDemoStore) {
        setPhotoError('Demo store product photos cannot be uploaded to Cloudflare R2.');
        return;
      }
      if (!isOnline) {
        setPhotoError(
          'You are currently offline. Connect to the internet to upload this photo, or remove the staged photo to save SKU text details offline.'
        );
        return;
      }

      setIsUploadingPhoto(true);
      setUploadProgress(5);
      setPhotoError(null);
      try {
        const uploaded = await uploadProductPhotoToR2({
          businessId: currentBusiness.id,
          productId: targetProductId,
          blob: stagedPhoto.blob,
          fileName: stagedPhoto.fileName,
          contentType: stagedPhoto.blob.type,
          previousObjectKey: existingR2Key,
          onProgress: (pct) => setUploadProgress(pct),
        });

        void warmProductPhotoCache(uploaded.publicUrl, stagedPhoto.blob);
        if (existingImageUrl && existingImageUrl !== uploaded.publicUrl) {
          void evictProductPhotoCache(existingImageUrl);
        }

        photoPatch = {
          imageUrl: uploaded.publicUrl,
          imageR2Key: uploaded.objectKey,
          imageUpdatedAt: new Date().toISOString(),
        };
      } catch (err: any) {
        const msg = err?.message || 'Failed to upload product photo to Cloudflare R2.';
        setPhotoError(msg);
        showToast(msg, 'error');
        setIsUploadingPhoto(false);
        return;
      }
      setIsUploadingPhoto(false);
    } else if (pendingRemovePhoto && productToEdit) {
      photoPatch = {
        imageUrl: null,
        imageR2Key: null,
        imageUpdatedAt: new Date().toISOString(),
      };
      if (existingR2Key && !isDemoStore && isOnline) {
        void deleteR2Object({
          scope: 'product',
          businessId: productToEdit.businessId || currentBusiness.id,
          objectKey: existingR2Key,
        });
      }
      if (existingImageUrl) {
        void evictProductPhotoCache(existingImageUrl);
      }
    }

    const cleanedItemClassCode = normalizeKraItemClassCode(itemClassCode);
    if (cleanedItemClassCode && !isValidKraItemClassCode(cleanedItemClassCode)) {
      showToast(
        `Item Class Code must be an 8 to 10 digit KRA/DigiTax code (e.g. ${DEFAULT_KRA_ITEM_CLASS_CODE}).`,
        'error'
      );
      return;
    }

    const normalizedOrigin = normalizeOriginNationCode(originNationCode) || 'KE';
    const parsedLevies = parseKraLeviesInput(leviesInput);
    const resolvedInsurable =
      insurableSetting === 'TRUE' ? true : insurableSetting === 'FALSE' ? false : undefined;
    const effectiveStocks = isServiceItem
      ? locations.reduce<Record<string, number>>((acc, loc) => ({ ...acc, [loc.id]: 0 }), {})
      : initialStocks;
    const effectiveReorder = isServiceItem ? 0 : reorder;

    if (productToEdit) {
      updateProduct(productToEdit.id, {
        name,
        sku,
        barcode,
        category: finalCat,
        buyingPrice: bPrice,
        sellingPrice: sPrice,
        unit,
        ...(explicitRate !== undefined ? { taxRate: explicitRate } : {}),
        taxTypeCode: resolvedExplicitCode,
        itemTypeCode,
        itemClassCode: cleanedItemClassCode || '',
        packageUnitCode: packageUnitCode || (isServiceItem ? 'NT' : 'CT'),
        quantityUnitCode: quantityUnitCode || 'U',
        originNationCode: normalizedOrigin,
        ...(resolvedInsurable !== undefined ? { insurable: resolvedInsurable } : { insurable: undefined }),
        levies: parsedLevies,
        reorderPoint: effectiveReorder,
        description: description || '',
        supplierId: supplierId || null,
        supplierName: suppName,
        stockByLocation: effectiveStocks,
        ...photoPatch,
      });
    } else {
      addProduct({
        id: targetProductId,
        name,
        sku,
        barcode,
        category: finalCat,
        buyingPrice: bPrice,
        sellingPrice: sPrice,
        unit,
        taxRate: explicitRate !== undefined ? explicitRate : 0.16,
        taxTypeCode: resolvedExplicitCode,
        itemTypeCode,
        itemClassCode: cleanedItemClassCode || undefined,
        packageUnitCode: packageUnitCode || (isServiceItem ? 'NT' : 'CT'),
        quantityUnitCode: quantityUnitCode || 'U',
        originNationCode: normalizedOrigin,
        ...(resolvedInsurable !== undefined ? { insurable: resolvedInsurable } : {}),
        ...(parsedLevies.length > 0 ? { levies: parsedLevies } : {}),
        reorderPoint: effectiveReorder,
        description: description || '',
        supplierId: supplierId || null,
        supplierName: suppName,
        stockByLocation: effectiveStocks,
        ...photoPatch,
      });
    }

    stopCameraStream();
    clearStagedPhoto();
    onClose();
  };

  const hasSavedPhoto = Boolean(productToEdit?.imageUrl && !pendingRemovePhoto);
  const canUploadToR2 = !isDemoStore && isOnline;

  return (
    <>
      <ModalOverlay
        isOpen={isOpen}
        onBackdropClick={handleModalClose}
        id="product-form-modal"
        containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      >
        <div className="bg-white w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden border border-slate-200 flex flex-col max-h-[96vh] sm:max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 bg-slate-900 text-white shrink-0">
          <div>
            <h3 className="font-bold text-sm sm:text-base">
              {productToEdit ? 'Edit Product Details' : 'Add New Inventory Item'}
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-400">
              Synchronized with cloud catalog across all branches
            </p>
          </div>
          <button
            type="button"
            disabled={isUploadingPhoto}
            onClick={handleModalClose}
            className="text-slate-400 hover:text-white p-1 rounded cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-3.5 sm:p-6 overflow-y-auto space-y-3.5 sm:space-y-4 flex-1">
          {/* AI Vision Packaging Scan Trigger */}
          {!productToEdit && (
            <div className="space-y-2">
              <button
                type="button"
                id="btn-ai-package-scan-form"
                onClick={() => setIsAiScannerOpen(true)}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-gradient-to-r from-indigo-50 via-blue-50 to-indigo-50 hover:from-indigo-100 hover:to-blue-100 border border-indigo-200 text-indigo-950 font-bold text-xs transition cursor-pointer shadow-2xs group"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div className="text-left">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-xs">Scan Package with Vision AI</span>
                      <span className="text-[9px] font-black uppercase bg-indigo-200 text-indigo-800 px-1.5 py-0.2 rounded-full">
                        Gemini Vision
                      </span>
                    </div>
                    <div className="text-[10px] text-indigo-600/80 font-normal mt-0.5">
                      Point camera or upload packaging to extract brand, title, weight, barcode & prices
                    </div>
                  </div>
                </div>
                <Sparkles className="w-4 h-4 text-amber-500 group-hover:scale-110 transition-transform shrink-0" />
              </button>

              {aiPopulatedNotice && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{aiPopulatedNotice}</span>
                </div>
              )}
            </div>
          )}

          {/* Product Catalog Photography (Cloudflare R2 Square WebP) */}
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Product Photo (512 × 512 Square WebP)
              </span>
              {stagedPhoto ? (
                <span className="text-[11px] font-mono tabular-nums text-blue-700 dark:text-blue-400 font-semibold">
                  Staged · {stagedPhoto.sizeKb} KB {stagedPhoto.format}
                </span>
              ) : hasSavedPhoto ? (
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                  R2 CDN · Cached offline
                </span>
              ) : pendingRemovePhoto ? (
                <span className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                  Removal staged
                </span>
              ) : (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Category monogram active
                </span>
              )}
            </div>

            {isCameraOpen ? (
              <div className="space-y-2.5">
                <div className="relative mx-auto w-full max-w-[260px] aspect-square rounded-xl overflow-hidden bg-slate-950 border border-slate-700">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="w-full h-full object-cover"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-3 rounded-lg border border-white/40"
                  />
                </div>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={stopCameraStream}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    Cancel Camera
                  </button>
                  <button
                    type="button"
                    disabled={isOptimizingPhoto}
                    onClick={() => void handleCaptureCameraFrame()}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Capture Square Photo</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3.5">
                {stagedPhoto ? (
                  <div className="w-20 h-20 rounded-xl overflow-hidden border border-blue-400 bg-slate-100 dark:bg-slate-800 shrink-0">
                    <img
                      src={stagedPhoto.previewUrl}
                      alt={name || 'Staged product preview'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <ProductThumbnail
                    name={name || 'New SKU'}
                    category={category}
                    categoryColor={selectedCategoryColor}
                    imageUrl={pendingRemovePhoto ? null : productToEdit?.imageUrl}
                    size="lg"
                  />
                )}

                <div className="flex-1 min-w-0 space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handlePhotoFileChange(e)}
                    className="hidden"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canUploadToR2 || isOptimizingPhoto || isUploadingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isOptimizingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      )}
                      <span>{stagedPhoto || hasSavedPhoto ? 'Replace Photo' : 'Upload Photo'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!canUploadToR2 || isOptimizingPhoto || isUploadingPhoto}
                      onClick={() => void handleOpenCamera()}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Camera className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      <span>Take Photo</span>
                    </button>

                    {stagedPhoto && (
                      <button
                        type="button"
                        disabled={isUploadingPhoto}
                        onClick={() => {
                          clearStagedPhoto();
                          setPhotoError(null);
                        }}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Discard</span>
                      </button>
                    )}

                    {!stagedPhoto && hasSavedPhoto && (
                      <button
                        type="button"
                        disabled={isUploadingPhoto}
                        onClick={() => setPendingRemovePhoto(true)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}

                    {pendingRemovePhoto && productToEdit?.imageUrl && !stagedPhoto && (
                      <button
                        type="button"
                        disabled={isUploadingPhoto}
                        onClick={() => setPendingRemovePhoto(false)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Keep Existing</span>
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {isDemoStore
                      ? 'Sign in with a live merchant account to upload product photos to Cloudflare R2.'
                      : !isOnline
                      ? 'Terminal is offline. Reconnect to upload new product photos.'
                      : 'Auto center-cropped to 512 × 512 WebP on save and cached offline on this terminal.'}
                  </p>
                </div>
              </div>
            )}

            {isUploadingPhoto && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                  <span>Uploading thumbnail to Cloudflare R2…</span>
                  <span className="font-mono tabular-nums">{uploadProgress}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(8, uploadProgress))}%` }}
                  />
                </div>
              </div>
            )}

            {(photoError || cameraError) && (
              <div className="flex items-start gap-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-[11px] font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{photoError || cameraError}</span>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Product Full Name *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Unga Jogoo Maize Flour 2kg"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">SKU / Code</label>
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono font-bold"
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-bold text-slate-700">Barcode (EAN/UPC)</label>
                <button
                  type="button"
                  onClick={generateBarcode}
                  className="text-[10px] text-blue-600 font-bold hover:underline flex items-center gap-0.5"
                >
                  <Sparkles className="w-2.5 h-2.5" /> Auto-gen
                </button>
              </div>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-8 pr-3 py-2 text-xs font-mono font-bold text-slate-800"
                />
                <Barcode className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700"
              >
                {categories.filter((c) => c !== 'All Items').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Unit of Measure</label>
              <input
                type="text"
                placeholder="packet, bottle, kg..."
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold"
              />
            </div>
          </div>

          {/* Linked Supplier / Supply Chain Association */}
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-xs font-bold text-slate-700">
                Primary Supplier / Vendor
              </label>
              <span className="text-[10px] text-slate-400">
                Supply chain tracking & replenishment
              </span>
            </div>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="">-- No Supplier Assigned (Unlinked) --</option>
              {suppliers.map((supp) => (
                <option key={supp.id} value={supp.id}>
                  {supp.name} ({supp.category || 'General'} • {supp.paymentTerms.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          {/* KRA eTIMS Fiscal Classification & Units */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <FileCheck className="w-3.5 h-3.5 text-blue-600" />
                KRA eTIMS Fiscal Classification
              </span>
              {productToEdit?.digitaxItemId ? (
                <span className="text-[10px] font-mono text-emerald-700 truncate max-w-[200px]">
                  Synced · {productToEdit.digitaxItemId}
                </span>
              ) : (
                <span className="text-[10px] text-slate-500">
                  Auto-registers on save / sale
                </span>
              )}
            </div>

            {/* What Kind? 3-card radio selector */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-slate-600">
                What kind?
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Item kind">
                {KRA_ITEM_TYPE_OPTIONS.map((opt) => {
                  const active = itemTypeCode === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setItemTypeCode(opt.code);
                        if (opt.code === '3' && packageUnitCode === 'CT') {
                          setPackageUnitCode('NT');
                        } else if (opt.code !== '3' && packageUnitCode === 'NT') {
                          setPackageUnitCode('CT');
                        }
                      }}
                      className={`text-left px-2.5 py-2 rounded-lg border transition cursor-pointer flex items-start gap-2 ${
                        active
                          ? 'bg-blue-50/70 border-blue-600 text-slate-900'
                          : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                          active ? 'border-blue-600' : 'border-slate-300'
                        }`}
                        aria-hidden="true"
                      >
                        {active && <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold leading-tight">{opt.label}</span>
                        <span className="block text-[10px] text-slate-500 mt-0.5">{opt.description}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Searchable KRA Classification Picker + Direct Manual Code */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2.5">
              <div className="relative">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Classification (search common KRA codes)
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={classSearchQuery}
                    onFocus={() => setIsClassPickerOpen(true)}
                    onBlur={() => window.setTimeout(() => setIsClassPickerOpen(false), 150)}
                    onChange={(e) => {
                      setClassSearchQuery(e.target.value);
                      setIsClassPickerOpen(true);
                    }}
                    placeholder={
                      selectedKraClassLabel
                        ? `${itemClassCode} · ${selectedKraClassLabel}`
                        : 'Search e.g. dairy, hardware, pharmacy, service...'
                    }
                    className="w-full bg-white border border-slate-300 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
                  />
                </div>
                {isClassPickerOpen && (
                  <div className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setItemClassCode('');
                        setClassSearchQuery('');
                        setIsClassPickerOpen(false);
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Auto (Category Rule / {DEFAULT_KRA_ITEM_CLASS_CODE})
                    </button>
                    {filteredKraClassOptions.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-slate-500">
                        No presets matched. Enter an 8–10 digit code directly.
                      </div>
                    ) : (
                      filteredKraClassOptions.map((opt) => (
                        <button
                          key={opt.code}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setItemClassCode(opt.code);
                            setClassSearchQuery('');
                            setIsClassPickerOpen(false);
                          }}
                          className={`w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 cursor-pointer flex items-center justify-between gap-2 ${
                            itemClassCode === opt.code ? 'bg-blue-50/70 font-semibold text-blue-800' : 'text-slate-800'
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          <span className="font-mono text-[10px] text-slate-500 shrink-0">{opt.code}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  KRA Code (optional)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  value={itemClassCode}
                  onChange={(e) => setItemClassCode(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                  placeholder={DEFAULT_KRA_ITEM_CLASS_CODE}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-800 placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Tax Code & Sold As ([Packaging] of [Unit]) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  KRA Tax Code
                </label>
                <select
                  value={taxTypeCode}
                  onChange={(e) => setTaxTypeCode(e.target.value as 'AUTO' | KraTaxTypeCode)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <option value="AUTO">Auto (From Tax Rules)</option>
                  <option value="B">B · Standard VAT (16%)</option>
                  <option value="E">E · Special VAT (8%)</option>
                  <option value="C">C · Zero-Rated (0%)</option>
                  <option value="A">A · Tax Exempt (0%)</option>
                  <option value="D">D · Non-VAT (0%)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Sold As
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Packaging unit"
                    value={packageUnitCode}
                    onChange={(e) => setPackageUnitCode(e.target.value)}
                    className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono font-semibold text-slate-800"
                  >
                    {KRA_PACKAGE_UNIT_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                    {!KRA_PACKAGE_UNIT_OPTIONS.some((o) => o.code === packageUnitCode) && (
                      <option value={packageUnitCode}>{packageUnitCode}</option>
                    )}
                  </select>
                  <span className="text-[11px] italic text-slate-500 shrink-0">of</span>
                  <select
                    aria-label="Quantity unit"
                    value={quantityUnitCode}
                    onChange={(e) => setQuantityUnitCode(e.target.value)}
                    className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono font-semibold text-slate-800"
                  >
                    {KRA_QUANTITY_UNIT_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                    {!KRA_QUANTITY_UNIT_OPTIONS.some((o) => o.code === quantityUnitCode) && (
                      <option value={quantityUnitCode}>{quantityUnitCode}</option>
                    )}
                  </select>
                </div>
              </div>
            </div>

            {/* Collapsible Optional Origin / Levies / Insurable */}
            <div className="pt-1 border-t border-slate-200/80">
              <button
                type="button"
                onClick={() => setShowAdvancedKraOptions((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                {showAdvancedKraOptions ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {showAdvancedKraOptions
                    ? 'Hide country, levies & insurance options'
                    : '+ Country, levies & insurance options'}
                </span>
              </button>

              {showAdvancedKraOptions && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Country of Origin
                    </label>
                    <select
                      value={
                        KRA_ORIGIN_COUNTRY_OPTIONS.some((o) => o.code === originNationCode)
                          ? originNationCode
                          : 'KE'
                      }
                      onChange={(e) => setOriginNationCode(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      {KRA_ORIGIN_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Levies (optional)
                    </label>
                    <input
                      type="text"
                      value={leviesInput}
                      onChange={(e) => setLeviesInput(e.target.value)}
                      placeholder="e.g. CTL"
                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-800 placeholder:text-slate-400"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Insurable (optional)
                    </label>
                    <select
                      value={insurableSetting}
                      onChange={(e) => setInsurableSetting(e.target.value as 'UNSET' | 'TRUE' | 'FALSE')}
                      className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      <option value="UNSET">Not specified</option>
                      <option value="FALSE">No (FALSE)</option>
                      <option value="TRUE">Yes (TRUE)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <p className="text-[10px] text-slate-500">
              Leave classification blank to inherit the category tax rule or default code ({DEFAULT_KRA_ITEM_CLASS_CODE}). Optional fields are only forwarded to DigiTax when provided.
            </p>
          </div>

          {/* Pricing & Margins */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Pricing ({currentLocation.currency}) & Profit Margin
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Buying Price
                </label>
                <input
                  type="number"
                  step="any"
                  value={buyingPrice}
                  onChange={(e) => setBuyingPrice(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Selling Price
                </label>
                <input
                  type="number"
                  step="any"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono font-bold text-blue-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Gross Margin
                </label>
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-3 py-2 text-xs font-bold font-mono">
                  {parseFloat(sellingPrice) > 0
                    ? `${(
                        ((parseFloat(sellingPrice) - parseFloat(buyingPrice)) /
                          parseFloat(sellingPrice)) *
                        100
                      ).toFixed(1)}%`
                    : '0%'}
                </div>
              </div>
            </div>
          </div>

          {/* Location-Specific Initial Inventory Counts */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Multi-Location Initial Stock Counts
              </span>
              <span className="text-[10px] text-slate-500">
                {isServiceItem ? 'Not tracked for Services' : 'Cloud synched'}
              </span>
            </div>

            {isServiceItem ? (
              <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2.5">
                Inventory tracking and DigiTax stock adjustments are skipped automatically for Service items (<span className="font-mono">item_type_code = 3</span>).
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {locations.map((loc) => (
                  <div key={loc.id} className="bg-white p-2 rounded-lg border border-slate-200">
                    <span className="text-[11px] font-bold text-slate-800 block truncate">
                      {loc.name}
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[10px] text-slate-400">Units:</span>
                      <input
                        type="number"
                        min="0"
                        value={initialStocks[loc.id] ?? 0}
                        onChange={(e) =>
                          setInitialStocks({
                            ...initialStocks,
                            [loc.id]: parseInt(e.target.value, 10) || 0,
                          })
                        }
                        className="w-20 bg-slate-50 border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer Submit */}
          <div className="pt-2 flex justify-between items-center gap-2">
            {productToEdit ? (
              <button
                type="button"
                disabled={isUploadingPhoto}
                onClick={() => {
                  deleteProduct(productToEdit.id);
                  handleModalClose();
                }}
                className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-600 font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Delete this product"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isUploadingPhoto}
                onClick={handleModalClose}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUploadingPhoto || isOptimizingPhoto}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                {isUploadingPhoto ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>
                  {isUploadingPhoto
                    ? `Uploading ${uploadProgress}%`
                    : productToEdit
                    ? 'Save Changes'
                    : 'Create Product'}
                </span>
              </button>
            </div>
          </div>
        </form>
        </div>
      </ModalOverlay>

      <PackageScannerModal
        isOpen={isAiScannerOpen}
        onClose={() => setIsAiScannerOpen(false)}
        onApplyParsedProduct={(parsed) => {
          applyAiParsedData(parsed);
          setIsAiScannerOpen(false);
        }}
      />
    </>
  );
};
