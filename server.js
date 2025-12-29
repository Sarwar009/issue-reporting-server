import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { MongoClient, ObjectId } from "mongodb";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

/* ===============================
   MongoDB Connection
================================ */

const client = new MongoClient(process.env.DATABASE_URL);
let db;
let usersCollection;
let issuesCollection;

async function connectDB() {
  try {
    await client.connect();
    db = client.db("issue_reporting");

    // collections
    usersCollection = db.collection("users");
    issuesCollection = db.collection("issues");

    console.log("MongoDB connected");
  } catch (err) {
    console.error("MongoDB connection failed:", err);
  }
}

await connectDB();

/* ===============================
   Middleware
================================ */

const authMiddleware = (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ message: "Unauthorized" });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { id, isAdmin }
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid token" });
  }
};

const adminMiddleware = (req, res, next) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ message: "Forbidden" });
  }
  next();
};

/* ===============================
   AUTH ROUTES
================================ */

// Register
app.post("/auth/register", async (req, res) => {
  try {
    let { name, email, password } = req.body;
    email = email.toLowerCase();

    const existingUser = await usersCollection.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await usersCollection.insertOne({
      name,
      email,
      password: hashedPassword,
      isAdmin: false,
      createdAt: new Date(),
    });

    res.status(201).json({ message: "User registered successfully" });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// Login
app.post("/auth/login", async (req, res) => {
  try {
    let { email, password } = req.body;
    email = email.toLowerCase();

    const user = await usersCollection.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign(
      { id: user._id.toString(), isAdmin: user.isAdmin },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.json({ token });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

app.get("/auth/me", authMiddleware, async (req, res) => {
  try {
    const user = await usersCollection.findOne(
      { _id: new ObjectId(req.user.id) },
      { projection: { password: 0 } } // password বাদ
    );

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    res.json(user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

/* ===============================
   ISSUE ROUTES
================================ */

// Create Issue
app.post("/issues", authMiddleware, async (req, res) => {
  try {
    const issue = {
      ...req.body,
      userId: new ObjectId(req.user.id),
      status: "pending",
      createdAt: new Date(),
    };

    await issuesCollection.insertOne(issue);
    res.status(201).json({ message: "Issue created" });
  } catch (err) {
    console.error("Create issue error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

app.get('/issues', async (req, res) => {
  try {
    const issues = await issuesCollection.find({}).toArray();
    res.json(issues);
  } catch (err) {
    console.error("Get all issues error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// Get My Issues
app.get("/issues/my", authMiddleware, async (req, res) => {
  try {
    const issues = await issuesCollection
      .find({ userId: new ObjectId(req.user.id) })
      .toArray();

    res.json(issues);
  } catch (err) {
    console.error("My issues error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// Get All Issues (Admin)
app.get("/issues", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const issues = await issuesCollection.find({}).toArray();
    res.json(issues);
  } catch (err) {
    console.error("All issues error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// Update Issue Status (Admin)
app.patch("/issues/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status } = req.body;

    const result = await issuesCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { status } }
    );

    if (!result.matchedCount) {
      return res.status(404).json({ message: "Issue not found" });
    }

    res.json({ message: "Issue updated" });
  } catch (err) {
    console.error("Update issue error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

/* ===============================
   SERVER START
================================ */

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
