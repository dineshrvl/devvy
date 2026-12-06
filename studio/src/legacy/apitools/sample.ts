/** A small OpenAPI 3.0 document used as the starting sample. */
export const SAMPLE_SPEC = `openapi: 3.0.3
info:
  title: Bookshop API
  version: 1.2.0
servers:
  - url: https://api.bookshop.example/v1
security:
  - bearerAuth: []
paths:
  /books:
    get:
      operationId: listBooks
      summary: List books
      tags: [books]
      security: []
      parameters:
        - name: limit
          in: query
          schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
        - name: genre
          in: query
          schema: { $ref: '#/components/schemas/Genre' }
      responses:
        '200':
          description: A page of books
          content:
            application/json:
              schema:
                type: object
                required: [items, total]
                properties:
                  items:
                    type: array
                    items: { $ref: '#/components/schemas/Book' }
                  total: { type: integer }
    post:
      operationId: createBook
      summary: Add a book
      tags: [books]
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/NewBook' }
      responses:
        '201':
          description: Created
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Book' }
        '422': { description: Validation failed }
  /books/{bookId}:
    parameters:
      - name: bookId
        in: path
        required: true
        schema: { type: string, format: uuid }
    get:
      operationId: getBook
      summary: Get one book
      tags: [books]
      security: []
      responses:
        '200':
          description: The book
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Book' }
        '404': { description: Not found }
    delete:
      operationId: deleteBook
      summary: Remove a book
      tags: [books]
      responses:
        '204': { description: Removed }
components:
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer }
  schemas:
    Genre:
      type: string
      enum: [fiction, history, science, poetry]
    NewBook:
      type: object
      required: [title, author, price]
      properties:
        title: { type: string, minLength: 1, maxLength: 200 }
        author: { $ref: '#/components/schemas/Author' }
        genre: { $ref: '#/components/schemas/Genre' }
        price: { type: number, minimum: 0, example: 12.5 }
        isbn: { type: string, pattern: '^[0-9]{13}$', example: '9780140449136' }
        publishedOn: { type: string, format: date }
    Book:
      allOf:
        - $ref: '#/components/schemas/NewBook'
        - type: object
          required: [id]
          properties:
            id: { type: string, format: uuid, readOnly: true }
            createdAt: { type: string, format: date-time, readOnly: true }
    Author:
      type: object
      required: [name]
      properties:
        name: { type: string }
        email: { type: string, format: email, nullable: true }
        coAuthors:
          type: array
          items: { $ref: '#/components/schemas/Author' }
`;
