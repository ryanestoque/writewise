"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "@/components/ui/toast";
import { getImageDimensions, rotateImageFile } from "@/lib/utils/image";

const ACCEPTED_MIME_TYPES = ["image/jpeg", "image/png"];
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB
const PREVIEW_ROTATION_MAX_DIM = 1440;

export interface RetakeTipInfo {
  tip: string;
  badgeLabel?: string;
}

interface UseWorksheetUploadPhotoOptions {
  fileInputRef: RefObject<HTMLInputElement | null>;
  cameraInputRef: RefObject<HTMLInputElement | null>;
  invalidMimeMessage?: string;
  onPhotoReady?: () => void;
  onPhotoCleared?: () => void;
}

/**
 * Shared state and image lifecycle hook for worksheet upload modals.
 * Detects orientation before preview render and defers full-resolution
 * 3072px canvas encoding until submission.
 */
export function useWorksheetUploadPhoto({
  fileInputRef,
  cameraInputRef,
  invalidMimeMessage = "Please select a JPEG or PNG photo. If you are using an iPhone/iPad, photos in HEIC format should be exported as JPEG.",
  onPhotoReady,
  onPhotoCleared,
}: UseWorksheetUploadPhotoOptions) {
  const previewUrlRef = useRef<string | null>(null);
  const originalFileRef = useRef<File | null>(null);
  const fileSeqRef = useRef(0);
  const rotationSeqRef = useRef(0);
  const onPhotoReadyRef = useRef(onPhotoReady);
  const onPhotoClearedRef = useRef(onPhotoCleared);

  useEffect(() => {
    onPhotoReadyRef.current = onPhotoReady;
    onPhotoClearedRef.current = onPhotoCleared;
  }, [onPhotoReady, onPhotoCleared]);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rotationDegrees, setRotationDegrees] = useState(0);
  const [isPortrait, setIsPortrait] = useState(true);
  const [isRotating, setIsRotating] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [lastRetakeTip, setLastRetakeTip] = useState<RetakeTipInfo | null>(null);

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, [revokePreviewUrl]);

  const clearPhoto = useCallback(
    (notifyCleared = true) => {
      fileSeqRef.current += 1;
      rotationSeqRef.current += 1;
      setDropError(null);
      revokePreviewUrl();
      originalFileRef.current = null;
      setRotationDegrees(0);
      setIsPortrait(true);
      setIsRotating(false);
      setSelectedFile(null);
      setPreviewUrl(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
      if (notifyCleared) {
        onPhotoClearedRef.current?.();
      }
    },
    [cameraInputRef, fileInputRef, revokePreviewUrl]
  );

  const handleFileChange = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setLastRetakeTip(null);

      if (!ACCEPTED_MIME_TYPES.includes(file.type)) {
        setDropError(invalidMimeMessage);
        toast.add({ type: "error", title: invalidMimeMessage });
        return;
      }

      if (file.size > MAX_FILE_SIZE) {
        const msg = "Image file size must be less than 15MB.";
        setDropError(msg);
        toast.add({ type: "error", title: msg });
        return;
      }

      const seq = ++fileSeqRef.current;
      rotationSeqRef.current += 1;
      setDropError(null);

      let detectedPortrait = true;
      try {
        const dims = await getImageDimensions(file);
        detectedPortrait = dims.height >= dims.width;
      } catch {
        // Fallback to portrait until <img> renders if metadata probe fails
      }

      if (fileSeqRef.current !== seq) return;

      revokePreviewUrl();
      const url = URL.createObjectURL(file);
      previewUrlRef.current = url;
      originalFileRef.current = file;
      setRotationDegrees(0);
      setIsPortrait(detectedPortrait);
      setIsRotating(false);
      setSelectedFile(file);
      setPreviewUrl(url);
      onPhotoReadyRef.current?.();
    },
    [invalidMimeMessage, revokePreviewUrl]
  );

  const handleRotateClockwise = useCallback(async () => {
    const baseFile = originalFileRef.current ?? selectedFile;
    if (!baseFile) return;

    const nextDegrees = (rotationDegrees + 90) % 360;
    const seq = ++rotationSeqRef.current;
    setRotationDegrees(nextDegrees);
    setIsPortrait((prev) => !prev);

    if (nextDegrees === 0) {
      revokePreviewUrl();
      const restoredUrl = URL.createObjectURL(baseFile);
      previewUrlRef.current = restoredUrl;
      setPreviewUrl(restoredUrl);
      setSelectedFile(baseFile);
      setIsRotating(false);
      return;
    }

    setIsRotating(true);
    try {
      const previewFile = await rotateImageFile(baseFile, nextDegrees, {
        maxDimension: PREVIEW_ROTATION_MAX_DIM,
        quality: 0.88,
      });
      if (rotationSeqRef.current !== seq) return;

      revokePreviewUrl();
      const newUrl = URL.createObjectURL(previewFile);
      previewUrlRef.current = newUrl;
      setPreviewUrl(newUrl);
      setSelectedFile(previewFile);
    } catch (err) {
      if (rotationSeqRef.current !== seq) return;
      console.error("Failed to rotate photo:", err);
      toast.add({
        type: "error",
        title: "Failed to rotate photo. Please try again.",
      });
    } finally {
      if (rotationSeqRef.current === seq) {
        setIsRotating(false);
      }
    }
  }, [revokePreviewUrl, rotationDegrees, selectedFile]);

  const prepareFileForSubmit = useCallback(async (): Promise<File | null> => {
    const baseFile = originalFileRef.current ?? selectedFile;
    if (!baseFile) return null;
    if (rotationDegrees === 0) {
      return baseFile;
    }

    const fullResRotated = await rotateImageFile(baseFile, rotationDegrees);
    revokePreviewUrl();
    const newUrl = URL.createObjectURL(fullResRotated);
    previewUrlRef.current = newUrl;
    setPreviewUrl(newUrl);
    setSelectedFile(fullResRotated);
    return fullResRotated;
  }, [revokePreviewUrl, rotationDegrees, selectedFile]);

  return {
    selectedFile,
    previewUrl,
    rotationDegrees,
    isPortrait,
    setIsPortrait,
    isRotating,
    dropError,
    setDropError,
    lastRetakeTip,
    setLastRetakeTip,
    clearPhoto,
    handleFileChange,
    handleRotateClockwise,
    prepareFileForSubmit,
  };
}
