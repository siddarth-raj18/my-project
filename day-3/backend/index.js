const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;
const datafile = path.join(__dirname, 'store-data.json');

app.use(cors());
app.use(express.json());

function readData() {
    return JSON.parse(fs.readFileSync(datafile, 'utf8'));
}

function saveData(data) {
    fs.writeFileSync(datafile, JSON.stringify(data, null, 2));
}

function sendError(res, status, message) {
    return res.status(status).json({ success: false, message });
}

if (!fs.existsSync(datafile)) {
    saveData({ products: [], cart: [], reviews: [] });
}

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// 1. GET all products with optional search, category filter and sorting
app.get('/api/products', (req, res) => {
    const data = readData();
    let products = [...data.products];
    const search = String(req.query.search || '').toLowerCase();
    const category = String(req.query.category || '').toLowerCase();
    const sort = String(req.query.sort || 'name');
    const order = String(req.query.order || 'asc').toLowerCase() === 'desc' ? -1 : 1;

    if (search) {
        products = products.filter(p => `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(search));
    }
    if (category) {
        products = products.filter(p => String(p.category).toLowerCase() === category);
    }
    if (['name', 'price', 'stock'].includes(sort)) {
        products.sort((a, b) => {
            const first = a[sort];
            const second = b[sort];
            return typeof first === 'string' ? first.localeCompare(second) * order : (first - second) * order;
        });
    }
    res.json(products);
});

// 2. GET one product with its reviews
app.get('/api/products/:id', (req, res) => {
    const data = readData();
    const product = data.products.find(p => p.id === req.params.id);
    if (!product) return sendError(res, 404, 'Product not found.');
    res.json({ ...product, reviews: data.reviews.filter(r => r.productId === product.id) });
});

// 3. GET dashboard statistics and cart items
app.get('/api/stats', (req, res) => {
    const data = readData();
    const cartItems = data.cart.map(item => {
        const product = data.products.find(p => p.id === item.productId);
        if (!product) return null;
        return {
            productId: product.id,
            name: product.name,
            price: product.price,
            stock: product.stock,
            quantity: item.quantity,
            lineTotal: product.price * item.quantity
        };
    }).filter(Boolean);

    res.json({
        totalProducts: data.products.length,
        totalStock: data.products.reduce((sum, p) => sum + p.stock, 0),
        inventoryValue: data.products.reduce((sum, p) => sum + p.price * p.stock, 0),
        totalReviews: data.reviews.length,
        cartItemCount: cartItems.reduce((sum, item) => sum + item.quantity, 0),
        cartValue: cartItems.reduce((sum, item) => sum + item.lineTotal, 0),
        cartItems
    });
});

// 4. POST create a product
app.post('/api/products', (req, res) => {
    const { name, category = '', description = '' } = req.body;
    const price = Number(req.body.price);
    const stock = Number(req.body.stock);
    if (!String(name || '').trim() || !Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) {
        return sendError(res, 400, 'Enter a product name, valid price and non-negative whole-number stock.');
    }

    const data = readData();
    if (data.products.some(p => p.name.toLowerCase() === name.trim().toLowerCase())) {
        return sendError(res, 409, 'A product with this name already exists.');
    }

    const product = {
        id: Date.now().toString(),
        name: name.trim(),
        category: String(category).trim(),
        description: String(description).trim(),
        price,
        stock
    };
    data.products.push(product);
    saveData(data);
    res.status(201).json({ success: true, message: 'Product created.', product });
});

// 5. POST add a product to the cart
app.post('/api/cart', (req, res) => {
    const productId = String(req.body.productId || '');
    const quantity = Number(req.body.quantity ?? 1);
    if (!productId || !Number.isInteger(quantity) || quantity < 1) {
        return sendError(res, 400, 'Enter a valid productId and quantity.');
    }

    const data = readData();
    const product = data.products.find(p => p.id === productId);
    if (!product) return sendError(res, 404, 'Product not found.');
    const cartItem = data.cart.find(item => item.productId === productId);
    const newQuantity = (cartItem ? cartItem.quantity : 0) + quantity;
    if (newQuantity > product.stock) return sendError(res, 409, 'Requested quantity is greater than available stock.');

    if (cartItem) cartItem.quantity = newQuantity;
    else data.cart.push({ productId, quantity });
    saveData(data);
    res.status(201).json({ success: true, message: 'Product added to cart.' });
});

// 6. POST add a review for a product
app.post('/api/reviews/:productId', (req, res) => {
    const productId = req.params.productId;
    const customerName = String(req.body.customerName || '').trim();
    const rating = Number(req.body.rating);
    const comment = String(req.body.comment || '').trim();
    if (!customerName || !Number.isInteger(rating) || rating < 1 || rating > 5 || !comment) {
        return sendError(res, 400, 'Enter your name, a rating from 1 to 5 and a review comment.');
    }

    const data = readData();
    if (!data.products.some(p => p.id === productId)) return sendError(res, 404, 'Product not found.');
    data.reviews.push({ id: Date.now().toString(), productId, customerName, rating, comment });
    saveData(data);
    res.status(201).json({ success: true, message: 'Review submitted.' });
});

// 7. PUT update a product
app.put('/api/products/:id', (req, res) => {
    const data = readData();
    const product = data.products.find(p => p.id === req.params.id);
    if (!product) return sendError(res, 404, 'Product not found.');

    const name = String(req.body.name ?? product.name).trim();
    const category = String(req.body.category ?? product.category).trim();
    const description = String(req.body.description ?? product.description).trim();
    const price = Number(req.body.price ?? product.price);
    const stock = Number(req.body.stock ?? product.stock);
    if (!name || !Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) {
        return sendError(res, 400, 'Enter a valid name, price and non-negative whole-number stock.');
    }
    if (data.products.some(p => p.id !== product.id && p.name.toLowerCase() === name.toLowerCase())) {
        return sendError(res, 409, 'Another product already uses this name.');
    }
    const cartItem = data.cart.find(item => item.productId === product.id);
    if (cartItem && cartItem.quantity > stock) {
        return sendError(res, 409, 'Stock cannot be lower than the quantity currently in the cart.');
    }

    Object.assign(product, { name, category, description, price, stock });
    saveData(data);
    res.json({ success: true, message: 'Product updated.', product });
});

// 8. PUT update cart quantity
app.put('/api/cart/:productId', (req, res) => {
    const quantity = Number(req.body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) return sendError(res, 400, 'Quantity must be a positive whole number.');

    const data = readData();
    const item = data.cart.find(cartItem => cartItem.productId === req.params.productId);
    if (!item) return sendError(res, 404, 'Cart item not found.');
    const product = data.products.find(p => p.id === item.productId);
    if (!product) return sendError(res, 404, 'Product not found.');
    if (quantity > product.stock) return sendError(res, 409, 'Requested quantity is greater than available stock.');

    item.quantity = quantity;
    saveData(data);
    res.json({ success: true, message: 'Cart quantity updated.' });
});

// 9. DELETE product and its cart/review records
app.delete('/api/products/:id', (req, res) => {
    const data = readData();
    const exists = data.products.some(p => p.id === req.params.id);
    if (!exists) return sendError(res, 404, 'Product not found.');
    data.products = data.products.filter(p => p.id !== req.params.id);
    data.cart = data.cart.filter(item => item.productId !== req.params.id);
    data.reviews = data.reviews.filter(review => review.productId !== req.params.id);
    saveData(data);
    res.json({ success: true, message: 'Product, cart item and reviews deleted.' });
});

// 10. DELETE an item from the cart
app.delete('/api/cart/:productId', (req, res) => {
    const data = readData();
    const exists = data.cart.some(item => item.productId === req.params.productId);
    if (!exists) return sendError(res, 404, 'Cart item not found.');
    data.cart = data.cart.filter(item => item.productId !== req.params.productId);
    saveData(data);
    res.json({ success: true, message: 'Cart item removed.' });
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});