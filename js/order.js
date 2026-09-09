import { submitSecureWebsiteOrder } from './order-checkout.js';
import { orderServiceEnabled } from './firebase-config.js';
import { db, storage } from './firebase-config.js';
import { collection, addDoc, doc, onSnapshot, updateDoc, increment } from "https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js";
import { ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.11.0/firebase-storage.js";

const orderForm = document.getElementById('orderForm');
const submitBtn = document.getElementById('submitBtn');
const alertBox = document.getElementById('alertBox');
const orderDetailsInput = document.getElementById('orderDetails');

const btnText = document.querySelector('.btn-text');
const btnLoader = document.querySelector('.btn-loader');

const uploadPrescriptionBtn = document.getElementById('uploadPrescriptionBtn');
const uploadSourceModal = document.getElementById('uploadSourceModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const chooseCameraBtn = document.getElementById('chooseCameraBtn');
const chooseGalleryBtn = document.getElementById('chooseGalleryBtn');
const prescriptionGalleryImage = document.getElementById('prescriptionGalleryImage');
const prescriptionCameraImage = document.getElementById('prescriptionCameraImage');
const imagePreviewContainer = document.getElementById('imagePreviewContainer');
const imagePreview = document.getElementById('imagePreview');
const removeImageBtn = document.getElementById('removeImageBtn');

// Cropper elements
const cropModal = document.getElementById('cropModal');
const closeCropModalBtn = document.getElementById('closeCropModalBtn');
const cropperImage = document.getElementById('cropperImage');
const rotateLeftBtn = document.getElementById('rotateLeftBtn');
const rotateRightBtn = document.getElementById('rotateRightBtn');
const saveCropBtn = document.getElementById('saveCropBtn');
const cancelCropBtn = document.getElementById('cancelCropBtn');
const editImageBtn = document.getElementById('editImageBtn');

let selectedImageFile = null;
let originalImageFile = null;
let cropperInstance = null;

// Modal Logic
if (uploadPrescriptionBtn && uploadSourceModal) {
    // Detect mobile device
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

    uploadPrescriptionBtn.addEventListener('click', () => {
        if (isMobile) {
            uploadSourceModal.classList.remove('hidden');
        } else {
            // On desktop, open file selector directly
            prescriptionGalleryImage.click();
        }
    });

    const closeModal = () => {
        uploadSourceModal.classList.add('hidden');
    };

    closeModalBtn.addEventListener('click', closeModal);

    // Close on click outside modal card
    uploadSourceModal.addEventListener('click', (e) => {
        if (e.target === uploadSourceModal) {
            closeModal();
        }
    });

    // Choose Camera Option
    chooseCameraBtn.addEventListener('click', () => {
        closeModal();
        prescriptionCameraImage.click();
    });

    // Choose Gallery Option
    chooseGalleryBtn.addEventListener('click', () => {
        closeModal();
        prescriptionGalleryImage.click();
    });
}

// Cropper Modal Logic
const closeCropModal = () => {
    if (cropModal) cropModal.classList.add('hidden');
    if (cropperInstance) {
        cropperInstance.destroy();
        cropperInstance = null;
    }
    if (cropperImage) cropperImage.src = '';
};

if (closeCropModalBtn) closeCropModalBtn.addEventListener('click', closeCropModal);
if (cancelCropBtn) cancelCropBtn.addEventListener('click', closeCropModal);

if (cropModal) {
    cropModal.addEventListener('click', (e) => {
        if (e.target === cropModal) {
            closeCropModal();
        }
    });
}

// Rotation controls
if (rotateLeftBtn) {
    rotateLeftBtn.addEventListener('click', () => {
        if (cropperInstance) {
            cropperInstance.rotate(-90);
        }
    });
}

if (rotateRightBtn) {
    rotateRightBtn.addEventListener('click', () => {
        if (cropperInstance) {
            cropperInstance.rotate(90);
        }
    });
}

// Save Crop logic
if (saveCropBtn) {
    saveCropBtn.addEventListener('click', () => {
        if (cropperInstance) {
            const canvas = cropperInstance.getCroppedCanvas({
                maxWidth: 2048,
                maxHeight: 2048,
                imageSmoothingEnabled: true,
                imageSmoothingQuality: 'high',
            });
            
            if (canvas) {
                canvas.toBlob((blob) => {
                    if (blob) {
                        // Create a file object from blob
                        selectedImageFile = new File([blob], originalImageFile.name, {
                            type: originalImageFile.type || 'image/jpeg'
                        });
                        
                        // Show preview
                        const previewUrl = URL.createObjectURL(blob);
                        imagePreview.src = previewUrl;
                        imagePreviewContainer.style.display = 'flex';
                        
                        closeCropModal();
                    } else {
                        alert('حدث خطأ أثناء معالجة الصورة.');
                    }
                }, originalImageFile.type || 'image/jpeg', 0.85);
            } else {
                alert('حدث خطأ أثناء استخراج الصورة.');
            }
        }
    });
}

// Edit limits button
if (editImageBtn) {
    editImageBtn.addEventListener('click', () => {
        if (originalImageFile) {
            openCropper(originalImageFile);
        }
    });
}

// Open cropper with file
function openCropper(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        cropperImage.src = e.target.result;
        cropModal.classList.remove('hidden');
        
        if (cropperInstance) {
            cropperInstance.destroy();
        }
        
        cropperInstance = new Cropper(cropperImage, {
            viewMode: 1,
            dragMode: 'move',
            autoCropArea: 0.9,
            responsive: true,
            restore: true,
            checkCrossOrigin: false,
            checkOrientation: true,
            rotatable: true,
            scalable: false,
            zoomable: true,
            zoomOnTouch: true,
            zoomOnWheel: true,
        });
    };
    reader.readAsDataURL(file);
}

// File Selection Logic
function handleFileSelection(file) {
    if (file) {
        if (!file.type.startsWith('image/')) {
            alert('يرجى اختيار ملف صورة صالح.');
            return;
        }
        originalImageFile = file;
        openCropper(file);
    }
}

if (prescriptionGalleryImage) {
    prescriptionGalleryImage.addEventListener('change', (e) => {
        handleFileSelection(e.target.files[0]);
    });
}

if (prescriptionCameraImage) {
    prescriptionCameraImage.addEventListener('change', (e) => {
        handleFileSelection(e.target.files[0]);
    });
}

if (removeImageBtn) {
    removeImageBtn.addEventListener('click', () => {
        if (prescriptionGalleryImage) prescriptionGalleryImage.value = '';
        if (prescriptionCameraImage) prescriptionCameraImage.value = '';
        selectedImageFile = null;
        originalImageFile = null;
        imagePreviewContainer.style.display = 'none';
        imagePreview.src = '';
    });
}

// Check URL Params and LocalStorage Cart
const urlParams = new URLSearchParams(window.location.search);
let cart = JSON.parse(localStorage.getItem('elbadry_cart')) || [];
let cartTotal = 0;

// Delivery fees logic
let deliveryFees = {};
onSnapshot(doc(db, 'settings', 'delivery'), (docSnap) => {
    if (docSnap.exists()) {
        deliveryFees = docSnap.data().fees || {};
        updateDeliveryFeeUI();
    }
});

const governorateSelect = document.getElementById('governorate');
const orderDeliveryInfo = document.getElementById('orderDeliveryInfo');
const orderDeliveryFeeVal = document.getElementById('orderDeliveryFeeVal');
const regionGroup = document.getElementById('regionGroup');
const regionSelect = document.getElementById('regionSelect');

let currentDeliveryFee = 0;

function updateDeliveryFeeUI() {
    if (!governorateSelect || !orderDeliveryInfo) return;
    
    let selectedGov = governorateSelect.value;

    if (selectedGov === 'الشرقية') {
        if(regionGroup) regionGroup.style.display = 'block';
        if(regionSelect) regionSelect.required = true;
        
        if (regionSelect && regionSelect.value === 'بلبيس') {
            selectedGov = 'الشرقية (بلبيس)';
        } else if (regionSelect && regionSelect.value === 'مناطق أخرى') {
            selectedGov = 'الشرقية (مناطق أخرى)';
        } else {
            selectedGov = null;
        }
    } else {
        if(regionGroup) regionGroup.style.display = 'none';
        if(regionSelect) regionSelect.required = false;
    }
    
    if (selectedGov) {
        currentDeliveryFee = deliveryFees[selectedGov] !== undefined ? deliveryFees[selectedGov] : 50;
        orderDeliveryFeeVal.textContent = `${currentDeliveryFee} ج.م`;
        orderDeliveryInfo.style.display = 'block';
    } else {
        currentDeliveryFee = 0;
        orderDeliveryInfo.style.display = 'none';
        orderDeliveryFeeVal.textContent = `0 ج.م`;
    }
}

if (governorateSelect) {
    governorateSelect.addEventListener('change', updateDeliveryFeeUI);
}

if (regionSelect) {
    regionSelect.addEventListener('change', updateDeliveryFeeUI);
}

if (urlParams.get('from') === 'cart' && cart.length > 0) {
    let orderDetailsText = "طلب من المتجر:\n";
    cart.forEach(item => {
        orderDetailsText += `- ${item.name} | الكمية: ${item.quantity} | السعر: ${item.price} ج.م\n`;
        cartTotal += (item.price * item.quantity);
    });
    orderDetailsText += `\nإجمالي المنتجات: ${cartTotal} ج.م\n`;
    orderDetailsInput.value = orderDetailsText;
}

orderForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (orderServiceEnabled) {
        await submitSecureWebsiteOrder({cart, selectedImageFile, currentDeliveryFee});
        return;
    }
    
    btnText.classList.add('hidden');
    btnLoader.classList.remove('hidden');
    submitBtn.disabled = true;
    alertBox.classList.add('hidden');
    
    const name = document.getElementById('name').value;
    const phone = document.getElementById('phone').value;
    let governorate = document.getElementById('governorate').value;
    const region = regionSelect ? regionSelect.value : '';
    if (governorate === 'الشرقية' && region) {
        governorate = `الشرقية (${region})`;
    }
    
    const address = document.getElementById('address').value || 'غير محدد';
    const orderDetails = orderDetailsInput.value;
    
    let prescriptionUrl = null;
    if (selectedImageFile) {
        try {
            const fileName = Date.now() + '_' + selectedImageFile.name;
            const storageRef = ref(storage, 'prescriptions/' + fileName);
            const snapshot = await uploadBytes(storageRef, selectedImageFile);
            prescriptionUrl = await getDownloadURL(snapshot.ref);
        } catch (error) {
            console.error("Error uploading image to Firebase: ", error);
            alertBox.textContent = 'نعتذر، حدثت مشكلة أثناء رفع الصورة. يرجى التواصل معنا لحل المشكله.';
            alertBox.className = 'alert alert-error';
            alertBox.classList.remove('hidden');
            
            btnText.classList.remove('hidden');
            btnLoader.classList.add('hidden');
            submitBtn.disabled = false;
            return; // Stop submission entirely since upload failed
        }
    }
    
    const finalOrderDetails = orderDetails + `\nرسوم التوصيل: ${currentDeliveryFee} ج.م`;
    const finalTotal = cartTotal > 0 ? cartTotal + currentDeliveryFee : currentDeliveryFee;

    const orderData = {
        name,
        phone,
        governorate,
        address,
        orderDetails: finalOrderDetails,
        deliveryFee: currentDeliveryFee,
        prescriptionUrl,
        items: cart,
        total: finalTotal,
        status: 'new',
        createdAt: new Date()
    };

    try {
        await addDoc(collection(db, "orders"), orderData);

        // Decrement stock in Firestore for items in the cart
        for (let item of cart) {
            if (item.stock !== undefined && item.stock !== null && item.stock !== '') {
                try {
                    const productRef = doc(db, 'products', item.id);
                    await updateDoc(productRef, {
                        stock: increment(-Number(item.quantity))
                    });
                } catch (stockErr) {
                    console.error(`Failed to decrement stock for product ${item.id}:`, stockErr);
                }
            }
        }
        
        // Show Success
        alertBox.textContent = 'تم إرسال طلبك بنجاح! سنتواصل معك قريباً.';
        alertBox.className = 'alert alert-success';
        
        // Clear Cart and Form
        localStorage.removeItem('elbadry_cart');
        orderForm.reset();
        
        // Clear image preview
        selectedImageFile = null;
        originalImageFile = null;
        if(prescriptionGalleryImage) prescriptionGalleryImage.value = '';
        if(prescriptionCameraImage) prescriptionCameraImage.value = '';
        imagePreviewContainer.style.display = 'none';
        imagePreview.src = '';
        
        // Reset UI Button after 3 seconds
        setTimeout(() => {
            btnText.classList.remove('hidden');
            btnLoader.classList.add('hidden');
            submitBtn.disabled = false;
        }, 3000);
        
    } catch (error) {
        console.error("Order submission error: ", error);
        alertBox.textContent = 'حدث خطأ أثناء إرسال الطلب. حاول مرة أخرى.';
        alertBox.className = 'alert alert-error';
        
        btnText.classList.remove('hidden');
        btnLoader.classList.add('hidden');
        submitBtn.disabled = false;
    }
});
