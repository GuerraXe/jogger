# Linear Algebra: Course Notes

## Learning Objectives

- Students will be able to solve a system of linear equations using Gaussian elimination.
- Students will be able to decide whether a matrix is invertible.
- Students will be able to explain linear independence and find a basis.

## Unit 1: Systems of Equations

### Linear systems

A linear system is a collection of linear equations that involve the same set of variables. A solution of a linear system is a list of numbers that makes every equation true at the same time. For example, x = 1, y = 2 solves both x + y = 3 and 2x - y = 0.

### Gaussian elimination

Gaussian elimination is an algorithm that uses row operations to reduce a matrix to row echelon form. It is the most important technique in this course and will be tested on the exam.

To solve a system with Gaussian elimination, follow these steps:

1. Write the augmented matrix of the system.
2. Use row operations to create zeros below each pivot.
3. Continue until the matrix is in row echelon form.
4. Solve for the variables using back substitution.

A pivot position is a location in a matrix that corresponds to a leading 1 in its reduced row echelon form.

### Echelon forms

Row echelon form is a matrix shape in which every nonzero row is above any rows of all zeros and each leading entry is to the right of the leading entry in the row above it.

Reduced row echelon form is a row echelon form in which every leading entry is 1 and is the only nonzero entry in its column. For example, the identity matrix is in reduced row echelon form.

## Unit 2: Matrices

### Matrix multiplication

Matrix multiplication is an operation that combines an m×n matrix with an n×p matrix to produce an m×p matrix. Order matters: in general AB is not equal to BA. Remember that the number of columns of the first matrix must equal the number of rows of the second.

### Inverse matrices

An inverse matrix is a matrix A⁻¹ such that A times A⁻¹ equals the identity matrix. A square matrix is called invertible if it has an inverse.

Inverse of a 2x2 matrix: A⁻¹ = (1/(ad − bc)) [d −b; −c a]

The determinant is a scalar value computed from a square matrix that tells whether the matrix is invertible. A matrix is invertible exactly when its determinant is not zero.

## Unit 3: Vector Spaces

### Span and independence

The span is the set of all linear combinations of a given set of vectors. A set of vectors is called linearly independent if no vector in the set is a linear combination of the others.

### Basis and dimension

A basis is a linearly independent set of vectors whose span is the whole space. Dimension is the number of vectors in any basis of a vector space. For example, the plane R² has dimension 2 because the standard basis has two vectors.

## Practice Problems

1. Use Gaussian elimination to solve x + y = 3 and 2x − y = 0.
Answer: x = 1, y = 2

2. Is the matrix with determinant 0 invertible?
Answer: No
